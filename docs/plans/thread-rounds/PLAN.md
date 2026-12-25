---
slug: thread-rounds
status: planning
created: 2026-12-24
---

# Keep going in the same thread after its work is done

**Idea:** `IDEA.md` is the north star. `MAP.md` holds the source evidence.

## Open Questions

Ordered by leverage; discussed one at a time.

### Q1: What happens to bigger work asked for while the pull request is still open?
- **Context:** Small fixes already join an open pull request. Work needing parallel agents is sent to a new thread (`protocol/app/lead.md`, step 9).
- **Options:** wait and start as the next round once merged; add it to the open pull request; choose each time.
- **Recommendation:** wait for the merge, saved in this thread as the next round.

### Q2: Where does a two-part plan's saved hardening list go?
- **Context:** Today it always becomes a separate follow-up thread right after Done.
- **Options:** offer it as this thread's next round; keep the separate thread.
- **Recommendation:** offer it as the next round, with a separate thread as the other choice.

### Q3: Agree the mockups
- **Context:** The choice to keep going, the start of a round in the chat, the thread list and header during a later round, and earlier rounds' documents are all visible.

### Q4: Who owns "the current round"?
- **Context:** Slug, branch, Done, approval, offers, check, mockups, review rounds and succession are all read from whole-thread history (MAP.md).
- **Options:** under comparison in a planning assignment; the lead decides, no user question unless it changes behavior.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Auto-merge holds any thread with an unverified earlier Done (`viewer/app/auto-merge.js:40`) | Scope to the current round | no | |
| W2 | A dependent follow-up waits on the parent's current branch name (`viewer/app/threads.js:1606`) | Bind it to the round or pull request it was created from | no | |
| W3 | Handoff files carry one plan, branch and pull request, and refuse a thread with a merged card | Export during a later round | no | |
| W4 | Packages, package members, multi-repo threads and threads fixing someone else's pull request | Whether each can start a round, and how | no | |
| W5 | No existing operation moves a live checkout to a fresh branch | Safe with dirty or unpushed work, and repeatable after a crash | no | |

## Decision Log

Append-only.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Follow-up work after a merge can continue in the same thread as a new round, for work of any size | Collin picked it over small-only and over a new thread with copied context | user |
| D2 | The lead recommends a new thread for unrelated work and keeping going for close work; the user can pick either | Collin's request | user |
| D3 | Plan mode is thorough | Collin's choice | user |
| D4 | Each round gets a new branch name ending in the thread id, cut from the latest default branch | Reusing the old name drags old commits along after squash merges and confuses which pull request is meant (MAP.md, Branches) | defaulted |

## Spec

Not written yet.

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

