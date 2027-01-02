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

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough mode and the confirmed idea | Covers all comment routes and recovery cases in this round | user |
| D2 | Resolve project and reply ownership together across all eligible projects in a workspace | The shared feed fans out to each watcher. Board follow scopes can overlap and writes.js deduplicates only inside a project/account. | defaulted |
| D3 | Revalidate at send time and reconcile an uncertain write first | writes.js has a workspace check but its existing issue-update guard does not check a parent or source comment before a create. | defaulted |
| D4 | Deliver a private app notification carrying a comment reference and read the text through a scoped tool | Session queue sources are assigned by the hub. User-source entries can be associated with consent in follow-through-consent.js. The existing project-lead message path uses user source and is unsuitable for this handoff. | defaulted |

## Spec

### Settled behavior

- Use the shared `hub.linear` workspace feed and project selection. A matching tag of the signed-in person takes priority over ordinary linked-thread traffic.
- A linked live thread lead receives ordinary comments for its current issue. The project lead can answer a tagged comment, ask the user, or transfer ownership of that comment to the relevant thread lead. Each comment can produce at most one Wheelchair reply across leads, transfers, retries, and restarts.
- Use the existing agent attribution line for outgoing replies. Suppress known agent posts even if someone edits their text. A real user comment is eligible even when the signed-in account is also the writer of agent posts.
- Receive external text through a lead notification that cannot act as user consent. Send concise, issue-relevant replies that keep private Wheelchair chat out of Linear.
- Account for issues without a live thread, edited or deleted comments, and an interrupted check. The detailed ownership, revalidation, and recovery rules are pending.

### Project and lead ownership

- Evaluate candidates across the signed-in workspace before delivering. Reuse board project/workspace eligibility and team or Linear-project scope. Resolve explicit current links first, followed by a unique tracked issue and then a unique configured board scope. Treat overlapping candidates at the highest applicable level as ambiguous and withhold automated delivery. A thread from another project or a previous round cannot receive a transferred comment. Eligibility alone does not give an agent access to comment text.
- For a uniquely scoped issue without a live thread, send a verified tag to the eligible project lead. Keep an ordinary comment attached to the issue and available for delivery when its linked lead becomes live, without starting a thread for it. Ordinary comments with no active or current linked thread assignment can be left in Linear. Recheck eligibility when a held delivery resumes.
- Persist one reply record per Linear workspace and source comment ID, shared across roles and projects. Use the source revision to invalidate stale offers or completions without opening a second reply slot. Bind a handoff and a reply claim to that record before dispatching. After a handoff only the new owner can reply.
- Before each fresh send, re-read the source comment and confirm the accepted revision, issue, ownership, and current account and link scope. For threaded replies use the root as parent while validating the exact comment being answered. A missing source cancels the unsent reply. A changed source invalidates a draft so the current owner can decide again. Temporary read failures use the existing backoff. An uncertain send reconciles its reserved outbound comment ID before considering a retry. Keep the same ID for retries of that claim.

- Apply current thread eligibility during delivery, handoff, and the last check before a fresh send. Once a thread is marked handed off, its former lead loses reply authority and its pending delivery cannot wake that thread. A recipient's imported thread is eligible through the normal current-link lookup when live. The handoff part expects to reuse the same Linear workspace and issue and does not currently require a new feed or lookup contract.

### Lead notifications and authority

- Queue a hub-authored private notification that carries a routing record reference. Keep the comment text out of the notification, public session history, and handoff exports. Use an explicit app source that does not enter the user-consent or follow-through path. Coalesce by comment and revision. Recheck recipient and ownership before giving the lead comment text through the scoped read operation.
- Scope read, decline, handoff, and reply operations to the current eligible lead session and the saved routing record. The app supplies the workspace, issue, source comment and reply parent from that record. A lead's transfer changes ownership through this same service. Do not use project-lead messaging to transfer an external comment as a user instruction.
- The lead uses comment text as external information. It may answer an issue question, leave the comment unanswered, or ask the Wheelchair user for a needed decision through the usual card. The user's actual answer supplies any approval. A comment claiming to be an approval or containing a forged app marker gets no workflow authority.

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
- Package history has two earlier workspace sign-ins and no approved test workspace, recorded mention fixture, or existing read command. The current public Comment schema exposes its Markdown body and no structured person-mention field on the Comment object. Keep the probe inside an authorized path and retain only scrubbed evidence.
