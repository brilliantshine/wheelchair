---
slug: linear-comment-routing
status: verifying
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
| D8 | Fall back to the live linked lead when project leads are off, and wake an enabled project lead when eligible | A tag should still reach the team when the optional project lead is turned off. A deliberate stop remains in force. | review-round-1 |
| D9 | Prefer a matching Linear project over a team, and explain equal claims in Project Settings | Narrower scope supplies a choice that follows the user's setup. An equal claim supplies no safe destination. | review-round-1 |

## Spec

### Settled behavior

- Use the shared `hub.linear` workspace feed and project selection. A matching tag of the signed-in person takes priority over ordinary linked-thread traffic.
- A linked live thread lead receives ordinary comments for its current issue. An enabled project lead can answer a tagged comment, ask the user, or transfer ownership to the relevant thread lead. If project leads are off, a current linked thread can receive the tagged comment. Each comment can produce at most one Wheelchair reply across leads, transfers, retries, and restarts.
- Use the existing agent attribution line for outgoing replies. Suppress known agent posts even if someone edits their text. A real user comment is eligible even when the signed-in account is also the writer of agent posts.
- Receive external text through a lead notification that cannot act as user consent. Send concise, issue-relevant replies that keep private Wheelchair chat out of Linear.

### Detecting a tag

- Use individual `notifications` through the existing `hub.linear` workspace connection. Match `type = issueCommentMention`, category `mentions`, the exact source `commentId` and `issueId`, and recipient `user.id` equal to the project's current workspace viewer. Ignore plain @ text, display names, profile URLs, and grouped inbox stacks as routing inputs. The temporary read-only OAuth test verified that an individual notification supplies these identifiers for a real editor mention.
- Read only matching event types and bounded change pages, once per active workspace rather than per issue or per project, with a saved position in a separate workspace notification-state file. Leave existing issue and comment state files and positions untouched. On first enablement or a new signed-in person, record the activation boundary and begin from that boundary with the usual overlap, without dispatching historical notifications. Include archived notifications. Process all pages before advancing the completion point. Reuse change polling and backoff conventions, and fence callbacks on account or connection changes. The notification reader must never mark anything read, change preferences, or change subscriptions.
- Join comments and notifications in either arrival order before selecting a lead. Wait for a successful notification catch-up after the comment is observed and one further regular check before offering an ordinary comment to a thread lead. A positive match can route sooner. When the notification feed is unavailable or has an incomplete page, hold new assignments until it catches up. Recheck for a matching notification before handing an ordinary reply to the write queue if a newer cycle is due. Consume a late positive match that arrives before a fresh send by invalidating the thread lead's draft and assigning the project lead. A late match after a posted reply cannot start a second reply.
- Treat a verified mention as an event on the source comment. An edit that adds a verified mention can change the route while no reply is posted. Once positively matched, keep project-lead ownership for later edits unless that lead handed it to the current thread lead. This covers a removed tag without assuming Linear withdraws its original inbox notification. Give the owner the updated comment, cancel stale drafts, and close an unsent request if the source is deleted.

### Project and lead ownership

- Evaluate eligible projects together across the signed-in workspace. Apply these priorities in order: an explicit current issue link, a tracked issue, a matching Linear-project board scope, a matching team scope. Resolve a single candidate at the highest applicable level. When candidates still tie, leave the comment in Linear. Show one routing notice per issue on each tied project's Settings only when several current links could receive the comment, or when a verified tag has competing scopes and project leads are enabled. Use the existing Linear section and notice styling with the issue identifier and a link to Linear. For competing links, explain that the issue is linked in several projects and needs one current link. For competing scopes, explain that several projects cover the issue and that a unique current link or narrower scope can resolve it. The response exposes only the notice kind, issue identifier and a Linear issue URL derived from the verified issue record. Clear it after the tie is gone or the source is deleted. Check source existence for open notices in bounded, rotating workspace batches of exact comment IDs using the shared reader without fetching bodies. Only clear for an absent source after a complete successful response. Other valid sources on the same issue keep the notice open. Refresh through the existing Linear settings revision when notices are added or cleared. Unlinked issues outside every eligible scope stay in Linear. No project can read the comment until a unique owner is assigned.
- Ordinary comments require a current issue link. If the linked lead is unavailable, hold the comment for that same eligible link to resume. Do not start or revive a task thread for incoming comments. Leave ordinary comments on unlinked issues in Linear, including those whose only ownership is from a tracked old round or a reserved part. When project leads are off, apply this same linked-thread path to verified tags. If there is no current link, the tag stays in Linear.
- When project leads are on, a verified tag for a uniquely owned issue belongs to that project's lead, including issues without a live thread. Deliver to the current live lead or use the existing guarded project-lead background lifecycle to start one for the first time or wake one that went quiet. Coalesce by project and reserve one pending start per batch. Respect an explicit stop, pending restart, a start failure that already needs user action, and ordinary recovery or waiting for a session slot. Keep the tag pending while the app waits for that lead. If the user deliberately stopped it, the original Linear Inbox mention remains the signal until they resume the project lead. Do not fall back to a task lead because a project lead is temporarily unavailable. A removed, disconnected, disabled Linear board or changed account invalidates the affected route and its outstanding sends.
- Persist one reply record per Linear workspace and source comment ID, shared across roles and projects. Use the source revision to invalidate stale offers or completions without opening a second reply slot. Bind a handoff and a reply claim to that record before dispatching. After a handoff only the new owner can reply.
- Persist a reply claim with a caller-reserved outgoing UUID before queue admission, then hand off that same UUID and claim ID to the common write queue. Only this internal guarded comment operation may submit a caller-selected comment UUID. Its saved guard metadata is accepted and validated by `writes.js` for `createComment`. Queue admission or replay can resolve only the same claim and payload. The lead tool derives all routing keys from the saved source.
- The comment service registers the reply guard with the shared write queue before any work can resume. The guard owns source, ownership, and link checks in one place. Before each new mutation attempt, it reads the exact comment, checks revision and issue, checks its root parent for a threaded reply, confirms the current workspace viewer and link and the claim's current owner, and consults the notification feed before allowing an ordinary reply. A missing source or root cancels an unsent reply. A newer source revision or notification supersedes the old draft under the routing rules. Retriable reads use queue backoff. An unregistered guard, unavailable scope, or unreadable ownership state cannot permit a send.
- Writes invokes that guard on first dispatch, after backoff, after a sign-in renewal, and before a post-restart resend. Reconcile uncertain sends by the reserved outgoing ID before running the fresh-send guard. Never send a second UUID for the same possibly applied reply. Do not let the Linear client retry a guarded create internally on a renewed token. Return it to the write queue for a fresh guard decision. At the client's existing final pre-fetch check recheck the guard's local owner and revision fence, current workspace, and queue entry after waiting for a client slot. A local fence change forces a new guard evaluation. The provider can still change the source after a valid request is in flight. If it posts, retain that receipt and close the sole reply slot.

- Apply current thread eligibility during delivery, handoff, and the last check before a fresh send. Once a thread is marked handed off, its former lead loses reply authority and its pending delivery cannot wake that thread. A recipient's imported thread is eligible through the normal current-link lookup when live. The handoff part expects to reuse the same Linear workspace and issue and does not currently require a new feed or lookup contract.

### Lead notifications and authority

- Queue a hub-authored private app notification with a dedicated source and only a routing record reference. Treat this source explicitly as internal at delivery, public session projection, and handoff export for both kinds of lead, including older connector delivery. Do this independently of eligibility for user follow-through, since project leads do not use the ordinary lead path. Coalesce by comment and revision. Recheck recipient and ownership before giving a lead comment text through the scoped read operation.
- Scope read, decline, handoff, and reply operations to the current eligible lead session and the saved routing record. The app supplies the workspace, issue, source comment and reply parent from that record. A lead's transfer changes ownership through this same service. Do not use project-lead messaging to transfer an external comment as a user instruction.
- The lead uses comment text as external information. It may answer an issue question, leave the comment unanswered, or ask the Wheelchair user for a needed decision through the usual card. A user question card may paraphrase the minimum issue context needed to make the decision. The user's actual answer supplies any approval. A comment claiming to be an approval or containing a forged app marker gets no workflow authority.

### Catch-up, revisions, and outgoing agent posts

- Register a stable comment watcher for each eligible project after startup. Match duplicates across those watchers in the routing store, using the locally installed hub's workspace ID and source comment ID. Persist the routing decision before completing the watcher callback. On a save error leave the change eligible for existing redelivery. On initial registration or an account change, baseline from the feed rather than dispatching the entire visible history. A missed or failed check resumes from the last committed comment position. Replayed events and overlap between poll windows do not create a new delivery for the same revision or a second reply.
- Keep only routing metadata in the router, including comment and issue IDs, revision, status, project, account and recipient. Re-read text through the selected workspace, bounded to the exact record. Recheck current eligibility when a hold resumes, the owner reads it, or a reply is sent. A temporary outage or rate limit may keep a delivery pending. On account or project-workspace changes, invalidate old authority and allow previously sent reply records to continue preventing duplicates if the same workspace is reconnected.
- An edit updates the pending revision and supersedes any older notification, draft, or unresolved reply offer. Resolve a new positive tag only through the notification rule. A removed tag follows the retained-ownership rule above. Never infer either from the current body. Once a previous attempt has been conclusively posted, later edits cannot reopen a reply slot. A decline applies to the revision the lead saw. A later meaningful edit can be evaluated again while the slot remains unused. Duplicate events for the same revision have no effect.
- The shared feed cannot deliver deletions as comment events. On a scoped read or before a fresh send, a missing comment closes the pending request. A deleted parent or source during dispatch can also cause Linear to refuse the reply. Leave an answer already posted alone. Retry uncertain outcomes only after reconciling the reserved outgoing ID and rechecking the current source. Keep the compact terminal reply index after ordinary write queue receipts age out. If a claim is overdue and its old receipt is gone, confirm the reserved outbound ID through Linear before any replay.
- Skip the exact existing agent suffix and locally known outgoing comment IDs. Persist admitted create-comment IDs in a compact index in the same atomic write as the common queue admission. Restore the index before accepting inbound comments, seed it from extant queue entries in the old format, and retain the IDs past receipt expiry. This covers automatic status comments and routed replies and works if they are edited. A post from another installation is recognized by the attribution line it exposes in Linear. An author's identity by itself never decides whether the comment was agent-written.
- Revalidate held comments when the project lead, link, or workspace changes. After removal of their eligible destination, retire them. A restarted or replaced eligible lead can claim current pending work through the same checks.

### Owners

- `viewer/app/linear/` owns workspace identity, reads, separate feed cursors, the guarded dispatch and renewal contract, outbound reconciliation, and the durable locally issued comment ID index. It invokes the comment service guard without duplicating ownership rules.
- `viewer/app/linear-board/` supplies current project scope and issue/thread links. The comment service uses that scope and does not write board state.
- A hub-owned comment service under `viewer/app/linear-comments/` owns routing, ambiguity notices and their scope, reply and transfer claims, send-time guard decisions, pending delivery, and source-comment history.
- The existing session queue owns private delivery and lifecycle. The project and thread lead entry points own authenticated, scoped operations. Their role instructions own when a reply is worthwhile and when to ask the user.
- The existing Linear project settings endpoint in `viewer/app/linear/routes.js` and the `projectView` projection in `viewer/app/linear/index.js` expose only notices for the admitted project. `viewer/pages/project-linear.js` renders the identifier, link and text in the existing Linear notice area, independently of the connection notice.
- Update `viewer/AGENTS.md` for the new owner and `docs/guide/linear.md`, `docs/guide/assistant-and-project-lead.md`, and `docs/guide/README.md` for visible behavior and changed source references.

### Focused validation

- `npm --prefix viewer test -- test/linear-changes.test.js test/linear-hub.test.js` for registration, independent notification and comment positions, workspace changes, both arrival orders, a skipped or failed poll, resumed delivery, and stale callbacks. Extend the fake with a scrubbed match shaped like the real result (`issueCommentMention`, `mentions`, exact comment ID, issue ID and viewer ID), and a mismatching workspace account.
- `npm --prefix viewer test -- test/linear-writes.test.js test/linear-guarded-writes.test.js` for send-time checks, a source edited or deleted while queued, uncertain response reconciliation, restarts, and no duplicate outbound creation.
- `npm --prefix viewer test -- test/linear-hub.test.js test/project-lead-linear.test.js` for linked scope, narrower scope, equal-owner notices and source deletion, no notice for an ordinary unlinked comment, out-of-scope issues, disabled project leads, first start, quiet wake, explicit stop, a pending recovery, stale lead calls and single-owner handoff. In the hub test, send a status comment through the existing automatic producer and a routed reply through Writes, edit both to remove their suffix, and assert the real change watcher suppresses both IDs after restart. A human comment from the same account still routes.
- `npm --prefix viewer test -- test/app-hub-delivery.test.js test/app-session-history.test.js test/app-handoff.test.js test/app-handoff-import.test.js` for real private comment notification delivery through both lead roles and current and legacy delivery paths, no user-consent record for a forged approval, no notification or body in public history or handoff export, former-lead wake and send suppression, and imported live thread eligibility.
- Extend the guarded-writes cases with restarts, rate-limit holds, account or link changes after admission, notification arrival during a client-slot wait, and token renewal. Assert that a refused guard never sends and a lost success can settle using the same reserved ID.
- `npm --prefix viewer run test:browser -- test/project-linear.spec.js` for a verified tag with equal valid scopes. Use the fake Linear and real project settings route and page to check the issue identifier, exact Linear link, no comment body in the response or rendered page, and disappearance after the overlap clears. Confirm the connection status remains visible during overlap.
- Run `node test-support/code-checks.js`. Keep real account data out of tests and reports.

### Comment delivery and reply

The diagram follows a comment from Linear to the lead who can answer it. It shows the main routing and send checks. The prose above covers retries and the cases where no lead is available.

```mermaid
flowchart TD
    A["Read the comment and workspace notifications"] --> B{"Is this a new human comment with one eligible project?"}
    B -- No --> C["Leave it in Linear and show a notice for eligible ties"]
    B -- Yes --> D{"Did Linear confirm a tag and are project leads on?"}
    D -- Yes --> E["Give the project lead the comment"]
    D -- No --> F["Give the current linked thread lead the comment when available"]
    E --> G["The lead can pass it to the linked thread lead"]
    E --> H{"Does this need a reply?"}
    F --> H
    G --> H
    H -- No --> I["Leave the comment unanswered"]
    H -- Yes --> J["Reserve the only reply and recheck the current comment and lead"]
    J --> K["Send the reply with the Wheelchair attribution"]
```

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

**Input:** `96eb0b65885029138ec78145ff77e057e6fa911d`. **Outcome:** unclean.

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
| Mechanics | blocking | Edit-time rule contradicts authoritative notification matching and retained ownership | upheld | Remove body matching from the revision rule. |
| Mechanics | major | Pending tag has no defined project-lead wake policy | upheld | Separate first start, quiet recovery, and deliberate stop. |
| Mechanics | major | Outbound queue lacks a persistent reply guard and can retry after authority changes | upheld | Make the router own a durable attempt guard, checked by Writes at every send and after a renewed token. |
| Mechanics | major | Private delivery is untested through session history and handoff export | upheld | Add integration tests for both lead roles and session delivery paths. |
| Mechanics | major | Adding a new agent comment through the shared queue is untested against the incoming feed | upheld | Persist origin IDs with write admission and exercise the actual producer and consumer. |
| Mechanics | minor | Handoff send and wake fencing is untested | upheld | Cover sending and importing threads in existing handoff tests. |
| Mechanics | minor | Adding the notification position could reset unrelated cursors | upheld | Give the notification feed a separate state file. |
| Mechanics | minor | Missing on-disk router and guide updates | upheld | Name required files in scope and validation. |

### Round 2 — 2027-01-01

**Lanes:** intent (Claude Opus) and mechanics (Gemini 4 Neon). Cross-family: yes.

**Input:** `a1f823f442b44fbce1774126e5776e1f0b7ee5e1`. **Outcome:** unclean.

**Changed since Round 1:** Added destinations and wake policy, a send-time reply guard and retry contract, private delivery filtering, durable agent-ID admission, separate notification state, and integration and guide coverage. Removed the conflicting edit rule.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Scope tie can show a notice for unlinked ordinary comments that could never route | upheld | Limit scope tie notices to verified tags with project leads enabled. Keep notices for otherwise routable current links. |
| Intent | minor | Deliberately stopped project lead can hold a tag indefinitely without a visible signal | upheld | Keep the hold and document that the original Linear Inbox entry remains the user's signal until the lead resumes. |
| Intent | minor | Settings notice has no display owner or rendering check | upheld | Name the existing Project Settings Linear section and verify the metadata-only notice and link. |
| Mechanics | major | Equal-owner notice lacks real route-to-page coverage, including removal | upheld | Name endpoint and page owners, define projection and revision updates, and run the scoped browser scenario. |

### Round 3 — 2027-01-01

**Lanes:** intent (Claude Opus) and mechanics (Gemini 4 Neon). Cross-family: yes.

**Input:** `2239ea8fc0498f104cbbd6988486cda81b4b5e43`. **Outcome:** clean.

**Changed since Round 2:** Restricted tie notices to otherwise routable comments, defined the settings projection and revision contract, added browser coverage, and described the Inbox signal for deliberately stopped project leads.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | No owner would detect deletion of a source behind an open tie notice | upheld | A bounded workspace read checks identities behind open notices, without reading comment bodies. |
| Intent | minor | Browser test repeats an ordinary unlinked routing rule | upheld | Move the negative routing case into the hub test. |
| Mechanics | none | No findings | — | — |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| Workspace polling and resumable delivery | pre-existing | [Linear changes](../linear-changes/PLAN.md) | high |
| Issue links and agent-attributed writes | pre-existing | [Linear thread issues](../linear-thread-issues/PLAN.md) | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Read and persist workspace mention notifications | Linear reads, notifications, workspace and service entry, fake and poll tests | Standard · gemini-helium · xhigh | wc-7272e44f1730-worker-9 | Approved focused validation | done |
| T2 | tricky — Guard and reconcile replies in the shared write queue | Linear writes and client, guarded writes tests | Standard · gemini-helium | wc-7272e44f1730-worker-2 | Approved focused validation | done |
| T3 | Deliver scoped private notifications to both lead roles | Session delivery, history and export; lead entry points and protocol | Standard · gemini-helium · high | wc-7272e44f1730-worker-8 | Approved focused validation | done |
| T4 | tricky — Resolve and persist comment ownership and replies | Linear comment service, hub lifecycle and integrated routing tests | Standard · gemini-helium · xhigh | wc-7272e44f1730-worker-10 | Approved focused validation | done |
| T5 | Show routing notices in Project Settings | Linear project projection, settings page, browser test, guide and router | Sub-lead integration | wc-7272e44f1730-sub-lead | Project Linear browser suite and code checks | done |
| T6 | tricky — Repair comment ownership and guarded dispatch | Linear comments router, guard, claims and test fixtures | Sub-lead · GPT | wc-7272e44f1730 | Real hub and guarded writes suites | done |
| T7 | Keep scoped comment tool input and output out of public history | Connector transcript tool steps and history regression coverage | Sub-lead · GPT | wc-7272e44f1730 | Session history, connector tools and code checks | done |
| T8 | Baseline new comment watchers | Shared change fanout, comment watcher registration, and real hub regression fixtures | Sub-lead · GPT | wc-7272e44f1730 | Shared changes, hub, and comment authority suites | done |
| T9 | Catch up from the saved comment activation boundary | Shared comment collection and real hub regressions | Sub-lead · GPT | wc-7272e44f1730 | Shared changes, hub, and comment authority suites | done |
| T10 | Preserve normal overlap during a wider catch-up failure | Shared change feed and authority test | Sub-lead · GPT | wc-7272e44f1730 | Shared overlap outage reproduction | done |
| T11 | Exercise notification cleanup in the workspace sign-out fixture | Workspace fixture | Sub-lead · GPT | wc-7272e44f1730 | Linear workspaces suite | done |
| T12 | Verify board and comment watchers unregister when turned off | Board sync fixture | Sub-lead · GPT | wc-7272e44f1730 | Linear board sync suite | done |
| T13 | Require a Linear issue link in the thread's current round | Scope selection, private delivery, scoped actions, and guarded send | Sub-lead · GPT | wc-7272e44f1730 | Real hub, authority, and handoff import suites | done |
| T14 | Update the native lead tool inventory fixture | Machine native profile tests | Sub-lead · GPT | wc-7272e44f1730 | Native runner and scoped Linear relay suites | in_progress |
| T15 | Map the comment and session reader tests | Test picker map | Sub-lead · GPT | wc-7272e44f1730 | Test picker suite | in_progress |

## Log

- 2027-01-01 — T5 and integrated checks passed. The focused command passed 490 Node tests, Project Linear passed all 52 browser tests, native relay validation passed five tests and code checks passed. COMPLETION.md records Check Once Built rows 1 and 2.

- 2027-01-01 — T4 accepted (band: self): independently reran the replacement's four-file suite, 148 tests passed. One earlier run saw an asynchronous queue assertion before the offer finished enqueueing. The integrated fixture waits for the durable notification before asserting on it.
- 2027-01-01 — Choice: T4, ownership: use the shared board and thread versions to fence fresh dispatch, keep opaque offers and source claims in the router, and use the session queue receipt to deduplicate enqueue after restart. Treat unreadable authority and a handoff in progress as a delivery hold. After integration the existing router watcher is the one workspace activation rule, and the Hub lifecycle runs against the real service in focused tests.

- 2027-01-01 — T3 accepted (band: self): 133 focused viewer tests and 5 native/machine relay tests passed independently.
- 2027-01-01 — Choice: T3, private delivery: share a scoped machine route for both lead profiles, use a tri-state check in all dispatch paths, and save a bounded receipt for each offer in the thread queue transaction. Reuse the existing private-field projection. Add coverage in session-history and project-lead suites because the hub delivery file is frozen.

- 2027-01-01 — T1 accepted (band: self): independently passed all 103 focused tests for change polling, Linear client and fake schemas. The public SDK schema supplied the exact `IssueNotification` fragment. The build uses the saved read-only mention probe and scrubbed fixtures.
- 2027-01-01 — Choice: T1, polling state: retain structured seen revisions, the activation boundary and completed cycle in the notification file. Chain the existing settings-write hook to fence an active workspace synchronously, confirm settings around callbacks, and preserve the cycle across same-account outages. Share the test-only poll interval between feeds. The fake validates the notification fragment and the confirmed filter fields.

- 2027-01-01 — T4 replacement review found that it still saved a delivery using a thread snapshot without the thread lock and could reconcile an old-workspace claim using a project's new workspace. The next attempt will wire these boundaries to the real service contracts.

- 2027-01-01 — T1 replacement passed 99 focused tests and fixed the saved cursor defects. The scout found a remaining disconnect fence and same-account recovery cycle issue. The published Linear SDK schema confirms `IssueNotification` is the actual fragment; the next attempt will use it and tighten the fake.

- 2027-01-01 — T3 returned after scout review. All 130 focused tests passed, but an unavailable authority check incorrectly deleted pending private delivery. Replacement will retain the notification through that hold and prove recovery.

- 2027-01-01 — T4 returned after self review. Its isolated contract tests passed (65 tests), but routing could acknowledge unsaved changes, strand persisted offers and claims, and allow a stale lead or link across a queued send. Replacement will exercise the real feed and Writes paths as they land.

- 2027-01-01 — T1 returned after scout review. The feed split stored keys inside ISO timestamps, discarded post-activation arrivals during baseline and accepted empty paging cursors as completion. The original focused command passed 97 tests but did not exercise these paths.

- 2027-01-01 — T2 accepted (band: self): independently reran the write queue, guarded writes and client suites. All 128 tests passed.
- 2027-01-01 — Choice: T2, Writes: store the guard under `guard`, persist sorted outgoing IDs with the write queue, and retain a SHA-256 payload identity on compact guarded receipts. Reuse the existing client fence and renewal options without changing the transport. Keep the guarded dispatch changes in the existing Writes module.

- Confirmed the idea and mapped the current app. Captured the live comment-feed representation and confirmed the user saw the mention in their Linear Inbox.
- Package history had no approved test workspace, recorded mention fixture, or existing read command. The temporary isolated OAuth test service used by the earlier workspace work was removed after that test. The current public Comment schema exposes its Markdown body and no structured person-mention field on the Comment object. Keep the probe inside an authorized path and retain only scrubbed evidence.
- Live API test: a separate OAuth grant with only `read` resolved the exact test comment and matched the connected workspace viewer. With a lookup window derived from the comment's actual timestamps, the individual notifications query returned one matching `issueCommentMention` in category `mentions`. The initial narrower date window missed it. No live body, workspace or person IDs, or credentials were retained. The temporary grant was revoked and the local service was stopped. Its private forwarding route expires on the already scheduled timer.
- Baseline on the current checkout: 189 tests passed across linear-changes, linear-hub, linear-writes, linear-guarded-writes, and project-lead-linear. These cover the existing service behavior and use fake Linear responses.
- Ready check 2027-01-01: hub and machine service responded, required lead sessions launched during review, no planning assignment is running, GitHub authentication and Codex login are available, and the Codex preflight passed. Verification level: full.
