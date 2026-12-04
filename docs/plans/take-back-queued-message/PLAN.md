---
slug: take-back-queued-message
status: planning
created: 2026-12-03
---

# Take back a queued message

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Overlap with 93f730a52402 (Take back a queued message): duplicate thread for the same feature
- **Context:** Active thread `93f730a52402` ("Take back a queued message", stage `no plan`, live lead `wc-93f730a52402-lead`) has the same title and appears to cover the same feature. Messaged its lead to check what it is doing.
- **Options:** Keep the plan as it is in this thread, or leave taking back a queued message out of this plan (leaving it to the other thread).
- **Recommendation:** Keep the plan as it is here (this thread already has a map and confirmed `IDEA.md`) unless you want to do the work in the other thread instead.

### Q1: What happens to the message's text when you take it back?
- **Context:** Removing a queued message from the lead's queue can either discard the text or put it back in the composer input box so you can edit or resend it.
- **Options:** Put the text back in the input box (preserving any draft already typed), or just drop the message.
- **Recommendation:** Put the text back in the input box so a quick typo fix is one tap and you never lose what you wrote.

### Q2: Should taking back also work in the assistant and project-lead pop-up?
- **Context:** Today the thread page (`viewer/pages/thread.js`) shows queued messages with **Send now**, while the floating pop-up (`viewer/pages/assistant-popup.js`) only shows local pending bubbles and does not render the lead queue.
- **Options:** Thread page only (including assistant and project-lead full thread pages), or both the thread page and the floating pop-up.
- **Recommendation:** Include the floating pop-up too, or keep it to the thread page if you prefer a smaller change.

### Q3: What happens to attached files if a taken-back message had attachments?
- **Context:** Attached files are already uploaded to the thread before the message is queued and are stored as trailing `[attached: <path>]` lines in the queued text, not browser `File` objects.
- **Options:** Depending on Q1, either drop the attachments (or leave the already-uploaded files as re-attachable references if restoring to the composer).
- **Recommendation:** Settle after Q1.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|
| W1 | 2026-12-03 | Uncertain delivery when a queued entry already has `submit_id` (e.g. a failed/timed-out machine submit vs 409 compacting): decide exact hub rule so we never claim a possibly-delivered message was cancelled while still letting genuinely undelivered messages be taken back. | no | open |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| D1 | Skip separate mockups for the Take back button on queued bubbles | Adding one small action button beside **Send now** on the existing queued message bubble reuses existing button styling and is a trivial visible part. | defaulted |
| D2 | Allow taking back any queued `source: 'user'` message regardless of whether the lead is busy, starting, switching, compacting, rate-limited, or waiting on a permission (refuse only if archived, frozen by handoff, or already delivered/uncertain) | Unlike **Send now**, taking back does not need the lead to be ready to accept input; users especially need it when a lead is stuck starting or paused. | defaulted |
| D3 | Assign a unique `id` to each newly enqueued message and accept either `id` or `at` when taking back | Prevents collisions if two messages are queued within the same millisecond while remaining backward-compatible with already-queued entries. | defaulted |
| D4 | One-tap take back with no confirmation dialog, showing an in-flight state and an inline notice if the message was already delivered | Keeps the phone interaction fast; if delivery won the race, the user sees clearly that it was already sent. | defaulted |

## Spec

To be written as design decisions land.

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

- 2026-12-03: `IDEA.md` confirmed (`mode: thorough`). `PLAN.md` created. Checked `session leads` and found active thread `93f730a52402` ("Take back a queued message", stage `no plan`). Messaged `wc-93f730a52402-lead` and posted overlap card.
