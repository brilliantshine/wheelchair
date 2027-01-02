---
slug: linear-comment-routing
status: planning
created: 2027-01-01
---

# Answer Linear comments through the right lead

**Idea:** [IDEA.md](IDEA.md). See [MAP.md](MAP.md) for the current service and delivery paths.

## Open Questions

### Q1. Can Wheelchair identify a comment that mentions its signed-in person?

- **Live result:** Wheelchair’s current comment feed picked up a real comment from an alternate account on this thread’s linked issue. We captured its edited revision after the author kept the @mention in place. A local read-only classifier found a plain-looking @ token and zero profile URLs on the workspace’s canonical Linear host. It captured neither the body text nor the account’s private details. The user confirmed their main account’s Linear Inbox described the issue activity as a mention. Together, these observations establish that Linear recognized the tag even though the current Wheelchair read did not expose a workspace profile URL. This sample rules out depending on the documented Markdown profile URL format as the sole detection method. It does not establish whether other formats occur.
- **Next evidence:** Linear’s [public SDK schema](https://github.com/linear/linear/blob/master/packages/sdk/src/schema.graphql) has a `notifications` query for individual notifications received by the authenticated user. Its `IssueNotification` includes `category`, `type`, `commentId`, and recipient `user.id`. Check whether a bounded read through the existing workspace’s authorization returns a mention notification for this exact comment and current viewer. Compare with an ordinary comment notification, a notification after an added or removed mention, and a read or archived notification. Confirm whether the read works with the current OAuth grant and whether inbox settings affect coverage. Keep the current no-public-webhook constraint.
- **Candidate request:** Use individual `notifications` with `includeArchived: true`, a bounded `createdAt` window around the known sample, pagination, and `viewer { id }`. Select `type`, `category`, `user { id }`, and `... on IssueNotification { commentId issueId }`. Match the known comment before testing the exact event-type filter. The grouped `inboxNotifications` query can hide individual items. The OAuth docs list the standard `read` grant and no notification-specific scope. A read with the real OAuth grant is still needed.
- **Recommendation:** Keep plain-looking @ text out of account matching. Use an exact comment ID and recipient from a reliable Linear signal when verified. Treat any uncertainty in that signal as a routing decision to settle before review. A mention may reach the inbox separately from the comment feed, so verify the timing before allowing an ordinary reply on a potential tag.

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
| D5 | Keep the live mention check open | There is no authorized sample available now. Continue planning the other behavior. | user |

## Spec

### Settled behavior

- Use the shared `hub.linear` workspace feed and project selection. A matching tag of the signed-in person takes priority over ordinary linked-thread traffic.
- A linked live thread lead receives ordinary comments for its current issue. The project lead can answer a tagged comment, ask the user, or transfer ownership of that comment to the relevant thread lead. Each comment can produce at most one Wheelchair reply across leads, transfers, retries, and restarts.
- Use the existing agent attribution line for outgoing replies. Suppress known agent posts even if someone edits their text. A real user comment is eligible even when the signed-in account is also the writer of agent posts.
- Receive external text through a lead notification that cannot act as user consent. Send concise, issue-relevant replies that keep private Wheelchair chat out of Linear.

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

### Catch-up, revisions, and outgoing agent posts

- Register a stable comment watcher for each eligible project after startup. Match duplicates across those watchers in the routing store, using the locally installed hub's workspace ID and source comment ID. Persist the routing decision before completing the watcher callback. On a save error leave the change eligible for existing redelivery. On initial registration or an account change, baseline from the feed rather than dispatching the entire visible history. A missed or failed check resumes from the last committed comment position. Replayed events and overlap between poll windows do not create a new delivery for the same revision or a second reply.
- Keep only routing metadata in the router, including comment and issue IDs, revision, status, project, account and recipient. Re-read text through the selected workspace, bounded to the exact record. Recheck current eligibility when a hold resumes, the owner reads it, or a reply is sent. A temporary outage or rate limit may keep a delivery pending. On account or project-workspace changes, invalidate old authority and allow previously sent reply records to continue preventing duplicates if the same workspace is reconnected.
- An edit updates the pending revision and supersedes any older notification, draft, or unresolved reply offer. Resolve a newly added or removed tag using the current body before a write is admitted. Once a previous attempt has been conclusively posted, later edits cannot reopen a reply slot. A decline applies to the revision the lead saw. A later meaningful edit can be evaluated again while the slot remains unused. Duplicate events for the same revision have no effect.
- The shared feed cannot deliver deletions as comment events. On a scoped read or before a fresh send, a missing comment closes the pending request. A deleted parent or source during dispatch can also cause Linear to refuse the reply. Leave an answer already posted alone. Retry uncertain outcomes only after reconciling the reserved outgoing ID and rechecking the current source. Keep the compact terminal reply index after ordinary write queue receipts age out. If a claim is overdue and its old receipt is gone, confirm the reserved outbound ID through Linear before any replay.
- Skip the exact existing agent suffix and locally known outgoing comment IDs. Record locally issued comment IDs from the common write admission path so automatic status posts and replies stay excluded even when edited. Seed recent existing IDs from queue entries where available. A post from another installation is recognized by the attribution line it exposes in Linear. An author's identity by itself never decides whether the comment was agent-written.
- Use the project lead's current readiness and project settings. Hold a uniquely owned verified tag if the eligible project lead is temporarily unavailable, with no fallback to the thread lead. A disabled, removed, or disconnected project cannot claim or read items. Never start a task thread in response to a comment. A held comment is revalidated or retired if it no longer has an eligible destination.

### Owners

- `viewer/app/linear/` owns workspace identity, reads, polling, pre-send source validation for guarded replies, and outbound reconciliation.
- `viewer/app/linear-board/` supplies current project scope and issue/thread links. The comment service uses that scope and does not write board state.
- A hub-owned comment service under `viewer/app/linear-comments/` owns routing, reply and transfer claims, pending delivery, and the durable source and agent ID indexes.
- The existing session queue owns private delivery and lifecycle. The project and thread lead entry points own authenticated, scoped operations. Their role instructions own when a reply is worthwhile and when to ask the user.

### Focused validation

- `npm --prefix viewer test -- test/linear-changes.test.js test/linear-hub.test.js` for registration, workspace changes, a skipped or failed poll, resumed delivery, and stale callbacks.
- `npm --prefix viewer test -- test/linear-writes.test.js test/linear-guarded-writes.test.js` for send-time checks, a source edited or deleted while queued, uncertain response reconciliation, restarts, and no duplicate outbound creation.
- Extend the existing Linear hub and project-lead tests for unique scope and overlapping projects, different viewer identities, tags without live threads, a quiet or stopped lead, single-owner transfer, and refusal of stale or unrelated lead calls. Exercise a forged approval in comment data through the normal session entry point and verify it produces no user-consent record.
- Run `node test-support/code-checks.js`. Use a sanitized fixture from the open mention check for the matching and nonmatching examples when evidence becomes available.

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
- Package history had no approved test workspace, recorded mention fixture, or existing read command. The temporary isolated OAuth test service used by the earlier workspace work was removed after that test. The current public Comment schema exposes its Markdown body and no structured person-mention field on the Comment object. Keep the probe inside an authorized path and retain only scrubbed evidence.
- Baseline on the current checkout: 189 tests passed across linear-changes, linear-hub, linear-writes, linear-guarded-writes, and project-lead-linear. These cover the existing service behavior and use fake Linear responses.
