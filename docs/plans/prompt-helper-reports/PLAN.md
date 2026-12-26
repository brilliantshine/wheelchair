---
slug: prompt-helper-reports
status: planning
created: 2026-12-26
---

# A finished helper's report arrives promptly

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

## Open Questions

### Q1: How does a report enter a turn that is still running?
- **Context:** Only a user's direct message to a lead can do so today. Codex, Claude and Pi
  accept input mid-turn. Kimi and Antigravity document it, but our shared adapter for them
  does not use it.
- **Options:** send the report into the turn wherever the AI accepts it, with a fallback
  elsewhere; or hand it over with the next tool result for every AI.
- **Recommendation:** the first. It reuses the existing receipts, so a report is not lost or
  sent twice. The fallback only tells the agent to end its turn, and never carries the report.

### Overlap with fe85c7628f70 (Split up giant code files and add linting): both change message delivery in `viewer/app/sessions.js`
- **Context:** Its plan is not approved. It would move the delivery code in `sessions.js`, possibly
  split `lead-input.js` later, and may stop files over 1,000 lines from growing. Its lead will
  take this work into account when ordering the split.
- **Options:** keep this plan as it is; or put the new rule in its own small file.
- **Recommendation:** its own small file, with only the calls to it added in `sessions.js`.

### Overlap with 2d9edbe33ea9 (Choose the starting branch): both change `viewer/app/sessions.js` and `machine/lib/native/tools.js`
- **Context:** Its lead says it changes session starts, not delivery. One part touches the queue: when
  a lead's first start fails over its branch, queued user and context messages move from
  `session.queue` to `thread._base_held`. That must keep working. Its build is nearly finished.
- **Options:** keep this plan and merge that work in once it lands; or leave the shared area out.
- **Recommendation:** keep this plan.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | An accepted mid-turn input triggers a reminder that calls it a user message (`machine/lib/native/reply-due.js:3-4,43`) | A report must not make an agent write a visible reply | no | |
| W2 | Delivering a result to a lead mid-turn makes the turn private and marks its open requests shared (`viewer/app/follow-through.js:153-174`) | A reply Collin is waiting for must stay visible | no | |
| W3 | Input during an agent's first turn is excluded (`hold.initial_role`) | Whether a sub-lead does its build in that turn, which would leave the main case unfixed | no | |
| W4 | A helper that fails or dies sends an app notice, not a result | A starter waiting mid-turn needs these too | no | |
| W5 | The Kimi and Antigravity mid-turn call is known from published documents only; Kimi is not installed here, and Google does not name the call | What we can rely on, and what happens when it is missing | no | |
| W6 | An open tool call delays when the AI sees new input; a command wait lasts up to 60 seconds | Whether an arriving report should end that wait early | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Three rounds, one pull request each: prompt reports, closing the gaps, the switch (card c7866503-6c40-af8b-7fbd-f26eb233495e) | Each part is tested before the next relies on it | user |
| D2 | Plan depth is thorough (card 33230cf4-022b-9a20-56b9-5e91edcdccee) | Rounds 2 and 3 put every project on this | user |

## Spec

Not yet drafted.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

None yet.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
