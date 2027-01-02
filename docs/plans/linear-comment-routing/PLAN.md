---
slug: linear-comment-routing
status: ready-for-review
created: 2027-01-01
---

# Answer Linear comments through the right lead

**Idea:** [IDEA.md](IDEA.md). See [MAP.md](MAP.md) for the current service and delivery paths.

## Open Questions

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
| D5 | Keep the live mention check open | There was no authorized sample available then. Continue planning the other behavior. | user |
| D6 | Match tags using Linear’s individual issue comment notifications | The read-only live check returned `issueCommentMention` in `mentions` for the exact sample comment, issue, and current signed-in workspace person. The comment feed showed a plain-looking @ token and no workspace profile URL. | defaulted |
| D7 | Give both feeds time to catch up and make a late match transfer authority only before a reply is committed | Linear publishes no atomic ordering promise across comments and notifications. A short wait plus a final synchronization point protects ordinary routing without holding it indefinitely. | defaulted |

## Spec

### Settled behavior

- Use the shared `hub.linear` workspace feed and project selection. A matching tag of the signed-in person takes priority over ordinary linked-thread traffic.
- A linked live thread lead receives ordinary comments for its current issue. The project lead can answer a tagged comment, ask the user, or transfer ownership of that comment to the relevant thread lead. Each comment can produce at most one Wheelchair reply across leads, transfers, retries, and restarts.
- Use the existing agent attribution line for outgoing replies. Suppress known agent posts even if someone edits their text. A real user comment is eligible even when the signed-in account is also the writer of agent posts.
- Receive external text through a lead notification that cannot act as user consent. Send concise, issue-relevant replies that keep private Wheelchair chat out of Linear.

### Detecting a tag

- Use individual `notifications` through the existing `hub.linear` workspace connection. Match `type = issueCommentMention`, category `mentions`, the exact source `commentId` and `issueId`, and recipient `user.id` equal to the project's current workspace viewer. Ignore plain @ text, display names, profile URLs, and grouped inbox stacks as routing inputs. The temporary read-only OAuth test verified that an individual notification supplies these identifiers for a real editor mention.
- Read only matching event types and bounded change pages, once per active workspace rather than per issue or per project, with an independent saved position. Include archived notifications. Process all pages before advancing the completion point. Reuse change polling and backoff conventions, and fence callbacks on account or connection changes. The notification reader must never mark anything read, change preferences, or change subscriptions.
- Join comments and notifications in either arrival order before selecting a lead. Wait for a successful notification catch-up after the comment is observed and one further regular check before offering an ordinary comment to a thread lead. A positive match can route sooner. When the notification feed is unavailable or has an incomplete page, hold new assignments until it catches up. Recheck for a matching notification before handing an ordinary reply to the write queue if a newer cycle is due. Consume a late positive match that arrives before a fresh send by invalidating the thread lead's draft and assigning the project lead. A late match after a posted reply cannot start a second reply.
- Treat a verified mention as an event on the source comment. An edit that adds a verified mention can change the route while no reply is posted. Once positively matched, keep project-lead ownership for later edits unless that lead handed it to the current thread lead. This covers a removed tag without assuming Linear withdraws its original inbox notification. Give the owner the updated comment, cancel stale drafts, and close an unsent request if the source is deleted.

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

- `npm --prefix viewer test -- test/linear-changes.test.js test/linear-hub.test.js` for registration, independent notification and comment positions, workspace changes, both arrival orders, a skipped or failed poll, resumed delivery, and stale callbacks. Extend the fake with a scrubbed match shaped like the real result (`issueCommentMention`, `mentions`, exact comment ID, issue ID and viewer ID), and a mismatching workspace account.
- `npm --prefix viewer test -- test/linear-writes.test.js test/linear-guarded-writes.test.js` for send-time checks, a source edited or deleted while queued, uncertain response reconciliation, restarts, and no duplicate outbound creation.
- Extend the existing Linear hub and project-lead tests for unique scope and overlapping projects, different viewer identities, tags without live threads, a quiet or stopped lead, single-owner transfer, and refusal of stale or unrelated lead calls. Exercise a forged approval in comment data through the normal session entry point and verify it produces no user-consent record.
- Run `node test-support/code-checks.js`. Keep real account data out of tests and reports.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Linear can omit a mention notification or publish it after the reply has already been sent | The observed comment body cannot distinguish a real tag from typed text. The app relies on Linear's positive account-scoped event and gives it an extra poll to arrive. An already posted reply stays the sole Wheelchair reply. | lead-check |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | A real alternate-account editor mention reaches the project lead of the selected workspace through the read-only individual-notification query. A plain @ string and a tag of a different account do not claim that route. | lead-check |
| 2 | Verify the built poller's behavior when the comment arrives first, a notification is read or archived, an edit changes the mention, or the source is deleted before sending. There is one reply claimant and no stale reply reaches Linear. | lead-check |

## Review Rounds

### Round 1 — 2027-01-01

**Lanes:** intent (Claude Opus) and mechanics (Gemini 4 Neon). Cross-family: yes.

**Input:** `96eb0b65885029138ec78145ff77e057e6fa911d`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Verified tag has no destination when project leads are off, the default | upheld | Specify linked-thread fallback, distinct from a transient project lead outage. |
| Intent | major | A project lead that has never started or has explicitly stopped has no defined delivery path | upheld | Set policy for first wake, ordinary inactivity, explicit stop, and wake failures. |
| Intent | major | Equal board claims silently strand unlinked tags, and no-scope tags have no stated destination | upheld | Prefer narrower scope, expose unresolved equal claims, and state the outside-scope outcome. |
| Intent | minor | Edit rule points back to body-based matching | upheld | Make the notification the sole authority and explain revision behavior. |
| Intent | minor | Ordinary unlinked comment hold is ambiguous | upheld | Hold only a currently linked issue with an unavailable lead. |
| Intent | minor | The comment privacy rule leaves user questions without context | upheld | Allow a minimum necessary paraphrase from the issue in a user question. |
| Intent | minor | Applicable guide entries are missing from the validation and owners | upheld | Update Linear and project lead guide entries, index, and affected references. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| Workspace polling and resumable delivery | pre-existing | [Linear changes](../linear-changes/PLAN.md) | high |
| Issue links and agent-attributed writes | pre-existing | [Linear thread issues](../linear-thread-issues/PLAN.md) | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- Confirmed the idea and mapped the current app. Captured the live comment-feed representation and confirmed the user saw the mention in their Linear Inbox.
- Package history had no approved test workspace, recorded mention fixture, or existing read command. The temporary isolated OAuth test service used by the earlier workspace work was removed after that test. The current public Comment schema exposes its Markdown body and no structured person-mention field on the Comment object. Keep the probe inside an authorized path and retain only scrubbed evidence.
- Live API test: a separate OAuth grant with only `read` resolved the exact test comment and matched the connected workspace viewer. With a lookup window derived from the comment's actual timestamps, the individual notifications query returned one matching `issueCommentMention` in category `mentions`. The initial narrower date window missed it. No live body, workspace or person IDs, or credentials were retained. The temporary grant was revoked and the local service was stopped. Its private forwarding route expires on the already scheduled timer.
- Baseline on the current checkout: 189 tests passed across linear-changes, linear-hub, linear-writes, linear-guarded-writes, and project-lead-linear. These cover the existing service behavior and use fake Linear responses.
