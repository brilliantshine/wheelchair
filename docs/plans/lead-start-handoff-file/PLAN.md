---
slug: lead-start-handoff-file
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-21
---

# Start a lead reliably, however long its thread is

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

## Open Questions

### Q1: What must a new lead read before waiting messages are released?
- **Context:** The start-up deadline is a fixed 120 s (`viewer/app/succession.js:19,23-28`) and IDEA.md rules out longer timeouts. Agents read a file in limited pieces, and 1 MiB of JSON is roughly 250k tokens (estimate), more than many models hold. Requiring a full read would make the largest threads fail their start-up in a new way. The built-in connection adds up to 13 minutes for large handoffs.
- **Options:** (a) essentials first, rest available in the same complete file; (b) whole file within 120 s; (c) whole file with extra time by size.
- **Recommendation:** (a). It narrows "really read the file" in IDEA.md to "opened the intact file and read the essentials", so choosing it is an `idea-change`.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Body size ceiling and 10 s submit timeout | Confirm a 1 MiB context passes hub to machine (`machine/service.js:507`, `viewer/app/sessions.js:1918`) | no | |
| W2 | Reading the file and running the confirm command | Check for each CLI and access mode, including read-only and workspace-write Codex | no | |
| W3 | Retirement points | List every place a session ends, so its file is removed once | no | |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is thorough | User's choice | user |
| 2 | The machine service swaps the text for a file pointer in lead-input submit, for kind `initialize` only | One place covers both paths and remote leads; it already rewrites this text (`machine/lib/lead-input.js:923`), and connectors match the typed `rec.text`, not the hub's text | defaulted |
| 3 | The hub keeps saving and sending the full context | Existing saved threads, chat labels and private storage need no migration | defaulted |
| 4 | Always use the file, at any size | One path to build and test | defaulted |
| 5 | An unconfirmed start is reported as `turn-failed` with a specific reason field | A hub without this change already refuses to open the gate on `turn-failed` (`viewer/app/succession.js:559-562`), so version differences fail closed | defaulted |
| 6 | The native transport is unchanged | It already uses a private file with an acknowledgement (`machine/lib/native/context.js`) | defaulted |

## Spec

Not written yet; grows as decisions land.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-21: Checked other threads for overlap. None.
