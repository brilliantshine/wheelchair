---
slug: linear-comment-routing
status: planning
created: 2027-01-01
---

# Answer Linear comments through the right lead

**Idea:** [IDEA.md](IDEA.md). See [MAP.md](MAP.md) for the current service and delivery paths.

## Open Questions

### Q1. What does Linear return for a mention made in its editor?

- **Context:** Linear [documents writing a mention as a profile URL](https://linear.app/developers/graphql#adding-mentions-in-markdown), and its [public schema](https://github.com/linear/linear/blob/master/packages/sdk/src/schema.graphql#L43174) exposes `viewer.url`. The existing change feed queries `Comment.body` but lacks a real editor-authored mention fixture. Neither source establishes the representation returned for that comment.
- **Evidence to get:** A test issue in an authorized workspace with a comment created by selecting the signed-in person from Linear’s @ picker. Compare the representation in the direct comment read and the change feed with the same workspace’s `viewer.id` and `viewer.url`. Check whether the same signal appears in plain @ text, a profile URL written as text, a link, quoted/code text, or a tag of another person. Keep tokens and live comment text out of logs, chat, fixtures and Git.
- **Recommendation:** Use an existing sample or a disposable issue supplied for the check. Record only the field shapes and comparison results. Prefer an explicit person ID if Linear exposes one. Otherwise use the exact workspace profile URL if the live check shows that it carries the mention signal.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Several local projects can share a workspace and follow overlapping issue scopes | Inspect which current board/link signals give an unambiguous project owner before any lead receives the comment | No | Open |
| W2 | The existing write queue is durable and asynchronous | Confirm where to recheck the source comment and current ownership when a reply is queued before an edit, deletion, relink, or sign-out | No | Open |
| W3 | Existing project-lead messaging can enter the user-message path | Trace queue admission, lead wake, reply tools and question cards so only a real Wheelchair user action can authorize work | No | Open |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough mode and the confirmed idea | Covers all comment routes and recovery cases in this round | user |

## Spec

### Settled behavior

- Use the shared `hub.linear` workspace feed and project selection. A matching tag of the signed-in person takes priority over ordinary linked-thread traffic.
- A linked live thread lead receives ordinary comments for its current issue. The project lead can answer a tagged comment, ask the user, or transfer ownership of that comment to the relevant thread lead. Each comment can produce at most one Wheelchair reply across leads, transfers, retries, and restarts.
- Use the existing agent attribution line for outgoing replies. Suppress known agent posts even if someone edits their text. A real user comment is eligible even when the signed-in account is also the writer of agent posts.
- Receive external text through a lead notification that cannot act as user consent. Send concise, issue-relevant replies that keep private Wheelchair chat out of Linear.
- Account for issues without a live thread, edited or deleted comments, and an interrupted check. The detailed ownership, revalidation, and recovery rules are pending.

### Owners to confirm

- `viewer/app/linear/` owns workspace identity, reads, change delivery, and outbound write guarantees.
- `viewer/app/linear-board/` owns project scope and issue links.
- Comment routing and lead notification owners are pending the boundary checks above.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| Workspace polling and resumable delivery | pre-existing | [Linear changes](../linear-changes/PLAN.md) | high |
| Issue links and agent-attributed writes | pre-existing | [Linear thread issues](../linear-thread-issues/PLAN.md) | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- Confirmed the idea. The source map is complete. A live mention fixture and authorized read path are still needed.
