---
slug: command-card-solid
status: planning
created: 2026-12-01
---

# Make the Run a command card solid

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: Stopping a running command — one tap or confirm?
- **Context:** Running a command requires a second tap ("Run it now?" -> "Yes, run it" / "Cancel") to prevent accidental execution. For stopping a running command, we need to decide whether a single tap stops it immediately or asks for confirmation.
- **Options:**
  - One tap stops it immediately.
  - Require a second confirmation tap ("Stop it now?" -> "Yes, stop it" / "Keep running").
- **Recommendation:** One tap — when a command is stuck or misbehaving, stopping it right away is safer and less frustrating than an extra confirm tap.

### Q2: How long should a waiting command card stay open before expiring?
- **Context:** Sudo cards expire after 1 hour (`waiting_ttl = 3600` in `sudo-helper/helper.py`). Command cards currently stay waiting indefinitely until run, declined, or withdrawn.
- **Options:**
  - 1 hour (matches sudo cards).
  - 30 minutes.
  - 4 hours.
  - 24 hours.
- **Recommendation:** 1 hour — matches sudo cards so both command cards follow the same rule.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Skip designer mockups for this feature | The visible changes (Stop button and live output in running state, Cancelled and Expired outcomes) reuse existing command/sudo card components and CSS classes (`actions`, `danger` button, `sudo-outcome`, `sudo-output`, `sudo-cut`) with no new layout or design language. | defaulted |
| 2 | Overlap with 439ce28d7757: Keep the plan as it is (stop button, live output, waiting expiry, and withdrawn-press ordering); thread 439ce28d7757 was working on dropped Run replies and archiving during a command, not these four items (overlap card d65feedd-5f84-429f-9524-39426233d98b) | Collin chose to keep both threads moving in parallel since their features are distinct and only share underlying files. | user |

## Spec

To be filled as Open Questions settle.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
