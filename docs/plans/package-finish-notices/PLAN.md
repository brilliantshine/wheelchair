---
slug: package-finish-notices
status: ready-for-review
created: 2026-12-05
---

# Package finish notices

**Idea:** [IDEA.md](IDEA.md). [MAP.md](MAP.md) traces the current hub paths.

## Open Questions

### Q2. Keep cross-hub handoff here or split it into a follow-up?

The package notice, dependency and archive checks, and restart recovery can go ahead while a separate follow-up handles evidence for members who move between hubs. The earlier decision to wait before moving a coordinator with reopened work applies wherever handoff is built.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use the thorough planning mode. | Collin selected Thorough. | user |
| 2 | Reuse the existing assistant notice and package layouts. Skip mockups for this copy-only change. | The package title, link, and notice text use the existing chat notice row. | defaulted |
| 3 | Keep the original finish and stop rules. | The split keeps the parent draft's behavior for stopped packages and uses the existing finish transition. | adopted |

| 4 | Overlap with b614c16d6c5f: Pull request merge notices is building current-completion merge evidence and keeping newer progress visible in the merge sweep. Let it land first and reuse it here. | Both features need the same answer about what merged. Package gates and recovery still belong here. (overlap card 4b606a6f-f459-46b3-8315-cea53c231c68) | user |

| 5 | Wait to move a coordinator while a member is known to have reopened and remains unsettled. | Collin chose to wait rather than add a separate transfer for a later member outcome. | user |

| 6 | Keep existing away-member lookup for an ordinary handoff. | The destination can accept another Done and update the PR after the move. Checking against the exported head would strand a legitimate merge. | review-round-3 |

## Spec

### 1. Use current merge evidence for owned members

**Prerequisite:** Build and verify on top of the landed Pull request merge notices work, tracked by thread `b614c16d6c5f` and `docs/plans/assistant-pr-merge-notices/PLAN.md` on `wc/b614c16d6c5f`. Its Spec items 1–3 own completion identity, accepted head evidence, merge-sweep attribution, legacy matching, and visibility of newer progress. Plan review can proceed against that contract. Before starting implementation, bring the landed change into this branch and confirm the helpers and test fixtures match the contract.

- Use a single owned-member check in package item status, finish recompute, opening dependent items, and coordinator archive admission. Start with the current Done/import boundary and use Pull request merge notices' current-boundary merge result, including its legacy handling. Reject the raw PR-level URL marker as evidence for package admission. Treat unretracted active progress newer than the boundary as open work through build, verifying and verified. Use the shared active-progress check and use persisted card order to settle equal timestamps if the prerequisite does not already do so. An unretracted post-verification card newer than the current Done/import boundary is also open work, whether running, finished, or skipped. Resolving or skipping the check leaves it open until the replacement Done is accepted. Retracting newer work restores the underlying completion only when no other newer work remains. When the user drops reopened work, allow the member lead to retract a finished or skipped post-verification card that is newer than the last Done and is unbound to any accepted Done. Use the existing retract card and reason, preserve the recorded check outcome in history, and leave other answered cards and cards bound to an accepted Done under the existing rules. Document this lead action in the post-verification and retract rules.
- Keep archive eligibility for archived members and carried outcomes for away members. Archived-only is enough for package finish and coordinator archive and still does not satisfy a dependency that requires a merged member. Dependencies block admission of new work while reopened, and existing opened work keeps running.

- Block coordinator handoff while a locally known member with an earlier merge has reopened and remains unsettled, including after an unmerged replacement Done. This includes a frozen member whose local record shows the older merge was superseded and for whom no current settlement is known. Ordinary away-only members still use the existing path. Reuse the current member check and name the blocking member. Allow export once its current completion is merged, it is archived, or withdrawal restores its prior merged completion. Show the reason in eligibility and recheck when freezing the coordinator. After the branch push, read current member records, check eligibility and pending invalidation, and serialize the exported outcomes from that same view under the thread-write commit serialization already shared by member saves. Hold it only for validation, staging the export and committing the freeze, with no remote calls or member locks. If the final view qualifies for a new finish, reconcile and persist that finish on the still-owned source before freezing it. Revalidate the view at the freeze and retry local calculation if it changed between writes. If reconciliation queues a coordinator message, keep the source local and deliver through the normal queue. Use the existing busy refusal until the coordinator is quiet. A stopped lead with pending work can be restarted through the ordinary flow. Retrying export keeps the recorded finish and does not enqueue it again. If the final check refuses, leave the coordinator local and return the refusal.
- Carry a merged outcome for an owned member only if its current package check accepts it. Clear a carried finish stamp if the serialized roadmap no longer qualifies or pending invalidation superseded it. When a member is genuinely away, keep the existing carried outcome and GitHub branch lookup. The destination can update the PR after handoff, including a fix or a claim commit. Do not treat a frozen, pre-handoff Done head as current away evidence. If a local frozen record proves a discovered merge belongs to known superseded work, exclude that merge from the away fallback and from any existing carried outcome used for display, dependencies, finish, or re-export. A superseded carried URL must not suppress the sweep for fresh evidence. Once the member returns, use the current owned-member rule and the prerequisite's existing import-boundary semantics.

### 2. Reconcile the coordinator from saved state

- Persist pending reconciliation in the same atomic write as any change that can affect the package's finish or which unopened items can start. Cover both member write paths and coordinator writes for roadmap edits, confirmation, and carried outcomes. Include ownership, archive, completion identity, current merge evidence and newer work. Leave a pending change intact across unrelated writes. When member changes supersede one another, retain evidence of a saved transition out of completion until its coordinator consumes it. A reopen followed by a retraction or an already-merged replacement Done must invalidate the earlier finish even when reconciliation sees only the final eligible state. A replacement Done with a materially different accepted PR set or head also supersedes the prior finish when it is already merged and no newer progress was posted. Compare the individual repo, URL and accepted head entries without regard to their array order. A repost with identical entries and no intervening work keeps the same finish identity, including during a temporary refresh of merge evidence. Use the current boundary for live admission while evidence is pending and retain the prior finish identity so that reobserving the same work restores it without another notice. A definitive conflicting result or saved reopened work invalidates it.
- Save the normalized repository needed for away lookup on the handed-off member with the ownership change. Reconciliation recovers a missing coordinator lookup repository from that saved value, so restart between export and coordinator update cannot strand an away member. Preserve existing carried repository values.
- Promptly process pending work after releasing the source lock. Retry at startup and on the existing periodic sweep. Under the coordinator lock, invalidate any superseded finish and apply the existing confirmed-roadmap finish rule. Use the member view from the shared thread-write commit serialization for the final decision and write, including notice derivation. A member change committed first must affect that decision. Re-read or revalidate the view there and retry a stale calculation before publishing a finish. Persist the consumed invalidation identity with the resulting finish state so a crash after that write cannot invalidate the new finish on replay. Clear a source mark only after that succeeds and only if it still names the processed change. Never take the coordinator lock while holding the member lock.
- Keep package status and closing-card checks correct before a pending refresh runs. Before coordinator archive, reconcile pending finish state under the coordinator lock and then require the current closing card whenever its confirmed roadmap is fully eligible, including when it had no finish stamp before the request. Do any slow preparation first and repeat the package checks at archive dispatch using a member view under the shared write serialization. A reopen saved before dispatch prevents archive. Begin the archive dispatch at that serialized admission point, then release the serialization before waiting for the machine response. On startup, clear validly identified stale finishes already present at upgrade, including a member with newer work or a superseded completion. Also check those stamps before a relevant write can restore eligibility. Keep valid historical finishes, including preserved records still awaiting the prerequisite's upgrade verification, and avoid generating historical notices while establishing the baseline. A genuinely new completion after an invalidated finish uses a fresh boundary.
- Keep existing member messages to the coordinator. Reconciliation also queues a wake-up when a previously blocked unopened item becomes eligible on a confirmed, unstopped roadmap even when no member message fires. If a pending dependency change made an unopened item temporarily ineligible and it is eligible again on refresh, wake the coordinator even if the prior reconciled view also listed it as eligible. Persist the wake-up and the existing package finish queue entry with their resulting coordinator state when a lead exists, then use existing queue delivery. A retried refresh must not enqueue the same transition again. Recompute succeeds independently of delivery and ordinary member-event deduplication. Existing members already opened keep running.

### 3. Show one assistant notice per package finish

- In the existing notice derivation, use the coordinator as the source and its newly set `finished_at` as the identity. Use “Package finished” or “Package stopped” when the coordinator already has the stop flag. Keep the existing stop behavior, including a stop with unopened items producing no finish transition on its own. The closing card adds no notice. A reopened package finishing again gets a fresh timestamp and notice.
- Keep the existing opt-in, notice history, deduplication, chat links, unread behavior, and privacy. Admit the notice in the serialized write that sets the finish timestamp. Enabling the assistant, restarting the hub, replaying a save, closing the package, or archiving an already finished package creates no duplicate or historical notice. Leave individual or package-member Done notices and coordinator requests on their existing paths.
- Update the assistant, handoff and Threads Archive guide answers and their index entries, including the source references affected by the change. Update the canonical coordinator rules for newly eligible work and for archive admission using current evidence for owned members and carried outcomes for away members.

### Validation

- `node --test viewer/test/app-packages.test.js viewer/test/app-merged.test.js`
  - Cover package decisions with stale single-repo and multi-repo evidence, reused primary PR URLs, equal-time card ordering, and a new Done already merged. Cover a changed already-merged Done with no progress, an unchanged repost whose evidence needs refreshing, a reordered multi-repo repost, and a reopen committing between the read and finish write. Exercise reopened build, verifying, Verified, newer post-verification through Resolve and Skip even without progress, withdrawal after each, refusal to retract a check attached to an accepted Done, dependency admission and coordinator archive including a reopen during remote plan preparation through machine event routes. Assert that observing an earlier merge while newer progress is pinned leaves the package open. Retain archived and away cases.
  - Restart an isolated hub after saving a relevant member change and before coordinator recompute. Cover a pending mark during startup and retry, and a second member change while a mark is being processed. Check a rapid reopen and retraction behind the coordinator lock, stale pre-upgrade finishes alongside valid historical ones, roadmap confirmation interrupted before recompute, one coordinator wake-up when a dependency becomes eligible again, and no duplicate finish on replay.
- `node --test viewer/test/app-handoff.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-ops.test.js viewer/test/app-handoff-restart.test.js viewer/test/protocol-rules.test.js machine/test/name-guard.test.js`
  - Exercise export refusal with known reopened work, including a locally frozen member and a reopen saved while the branch push is in flight, and export/import after settlement. Check a last merge during export publishes the finish on the original hub, leaves it local until the finish message is handled, and avoids duplicate notices on an export retry. Cover an away PR that merges at a claim or replacement head, exclusion of a known older merge including one already carried before upgrade, the first member handoff interrupted before storing the lookup repository on the coordinator, and older handoff files.
- `node --test viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-thread-list.test.js`
  - Cover coordinator-sourced finish text, stopped with unopened work, stopped then genuinely finished, re-finish, disabled interval, historical records on startup, closing-card replay, existing member Done notices, notice visibility and no private notice or reconciliation fields in public thread payloads.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-05
**Lanes:** Intent GPT / gpt-6.2-sol. Mechanics GPT / gpt-6.2-sol. Cross-family: no.

**Changed since the earlier draft:** Pull request merge notices owns shared completion evidence and merge sweep changes. This Spec owns package decisions, recovery and the assistant's package finish notice. Review the whole Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | blocking | Roadmap confirmation can lose the finish across restart. | upheld | Reconcile durable coordinator writes as well as member writes. |
| Intent | major | Retraction can unblock a dependent without waking the coordinator. | upheld | Queue a wake-up with the newly eligible transition. |
| Intent | major | A stale finish from before the upgrade can survive. | upheld | Correct stale stamps while baselining existing packages without backfill. |
| Intent | major | Handoff can carry a stale merge. | upheld | Use current evidence at export and preserve known blockers for away checks. |
| Intent | minor | The canonical archive rule still trusts carried evidence for owned members. | upheld | Include the coordinator protocol update. |
| Mechanics | blocking | Settled post-verification can still be pending replacement Done. | upheld | Keep finished and skipped post-verification open until Done or retraction. |
| Mechanics | major | Roadmap confirmation is a durable-recovery gap. | upheld | Use the same persistent recovery for coordinator mutations. |
| Mechanics | major | The away sweep can relabel an earlier merge after handoff. | upheld | Carry the known boundary or blocker and scope away lookup accordingly. |
| Mechanics | major | Coalescing member writes can lose a reopen. | upheld | Preserve the invalidation until consumed and record its identity with the coordinator write. |
| Mechanics | major | Pre-upgrade stale finish survives without a pending mark. | upheld | Correct stale finishes even without a mark, with historical notice suppression. |
| Mechanics | minor | The canonical archive rule would contradict owned-member admission. | upheld | Update the coordinator rule. |
| Mechanics | minor | Include targeted name guard validation. | upheld | Add the picker-selected command. |

### Round 2 — 2026-12-05
**Lanes:** Intent GPT / gpt-6.2-sol. Mechanics GPT / gpt-6.2-sol. Cross-family: no.

**Changed since Round 1:** Settled post-verification, pending reopen invalidation, startup baselines, coordinator-internal writes, waiting-work wake-up, and carried evidence at handoff. Validation and coordinator instructions now cover those changes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | major | Import's same-tree claim can make an expected head obsolete. | upheld | Recognize and test verified handoff claim equivalence. |
| Mechanics | major | The coordinator cannot observe a replacement Done on the original hub. | user-decision | Collin chose to keep the coordinator here until reopened work settles. |
| Mechanics | major | Export can keep a finish superseded by an unconsumed reopen. | upheld | Honor the same pending invalidation when exporting. |
| Mechanics | major | A fully eligible coordinator can be archived before the current finish stamp exists. | upheld | Reconcile first and require the current closing card. |
| Mechanics | major | A transient block can strand an unopened dependent. | upheld | Use pending dependency invalidations to queue a wake-up. |
| Mechanics | minor | Document away completion in the handoffs guide. | upheld | Include the guide and index. |
| Intent | major | A transferred coordinator lacks a path to clear a known reopen. | user-decision | Collin chose to keep the coordinator here until reopened work settles. |
| Intent | major | Import can discard a known expected head. | upheld | Preserve scoped evidence across member import. |
| Intent | minor | Document away completion in the handoffs guide. | upheld | Include the guide and index. |

### Round 3 — 2026-12-05
**Lanes:** Intent GPT / gpt-6.2-sol. Mechanics GPT / gpt-6.2-sol. Cross-family: no.

**Changed since Round 2:** Coordinator handoff waits for known reopened work to settle. The revised Spec also covers claim-head equivalence, scoped evidence after import, superseded finish on export, archive before reconciliation, and a dependent that becomes eligible again between refreshes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | major | A valid remote fix and replacement Done would fail the frozen-head check. | upheld | Keep existing away lookup for ordinary transfers. |
| Mechanics | major | A member can reopen while coordinator export waits for the push. | upheld | Read and serialize current member state with the final freeze, after the push. |
| Mechanics | major | A remote replacement Done can strand the package. | upheld | Keep existing away lookup for ordinary transfers. |
| Mechanics | major | The receiving hub cannot verify claim identity from a deleted branch. | upheld | Remove frozen-head matching for ordinary away lookups, which also removes the proposed claim exception. |
| Mechanics | major | First member export can lose the repository stamp across restart. | upheld | Persist the repository at member freeze and recover it through reconciliation. |

### Round 4 — 2026-12-05
**Lanes:** Intent GPT / gpt-6.2-sol. Mechanics GPT / gpt-6.2-sol. Cross-family: no.

**Changed since Round 3:** The final export check shares the member write boundary. Ordinary away-member lookup stays in place. A member handoff persists the lookup repository at freeze for restart recovery.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | major | Reconciliation can publish a finish from a view superseded by a saved reopen. | upheld | Use the shared commit boundary for the member view, finish and notice. |
| Mechanics | major | A frozen local member can carry evidence contradicting the away fallback. | upheld | Include known unsettled frozen members in the coordinator handoff gate. |
| Mechanics | minor | Document Archive admission in the Threads guide and index. | upheld | Add the Archive answer to the documentation scope. |
| Intent | major | A final merge during export can lose the source finish. | upheld | Reconcile a finish on the source before publishing the handoff. |
| Intent | major | A different already-merged Done can supersede a finish without intervening progress. | upheld | Treat changed PR set or accepted head as a new completion. |

### Round 5 — 2026-12-05
**Lanes:** Intent GPT / gpt-6.2-sol. Mechanics GPT / gpt-6.2-sol. Cross-family: no.

**Changed since Round 4:** Commit-order check for finish admission, source finish before handoff, known superseded merge on a frozen member, a changed already-merged Done, and Archive guide coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | major | A carried outcome from before upgrade can still satisfy a superseded merge. | upheld | Apply the exclusion to current and previously carried results. |
| Intent | major | A settled post-verification cannot currently be withdrawn. | upheld | Permit withdrawal through the existing card path for newer, unbound checks. |
| Intent | minor | An equivalent Done repost can refresh evidence and repeat the finish. | upheld | Preserve its prior finish identity during the refresh. |
| Mechanics | major | A source finish can queue work before handoff freezes. | upheld | Retain the local coordinator and use the existing quiet gate. |
| Mechanics | major | A saved superseded merge can drive package decisions. | upheld | Apply the exclusion to persisted results and continue the sweep. |
| Mechanics | major | Archive can use a snapshot superseded during slow preparation. | upheld | Do final admission at dispatch under the same write serialization. |
| Mechanics | minor | Changing the multi-repo array order can look like new work. | upheld | Compare the individual PR entries without order. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
| Existing assistant notice derivation and projection | partial | viewer/app/assistant-notices.js:18, viewer/app/chat.js:155 | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
