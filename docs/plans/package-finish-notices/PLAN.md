---
slug: package-finish-notices
status: ready-for-review
created: 2026-12-05
---

# Package finish notices

**Idea:** [IDEA.md](IDEA.md). [MAP.md](MAP.md) traces the current hub paths.

## Open Questions

### Q3. When should a dependent part count as started?

- **Before setup:** Admit the first start when the hub records the start and checks prerequisites, then continue normal startup. If a prerequisite reopens during setup, the admitted part can still start. A part with a recorded start is managed through the usual retry or archive paths.
- **After setup:** Keep the latest draft's last-moment check. A prerequisite that reopens during setup prevents the start, and a linked part with no first session can still be edited or dropped.
- **Recommendation:** Admit before setup. It gives Open, Restart, and Archive a single point at which the hub can decide which action goes first. Both options keep current merge evidence, restart recovery, and the closing summary check.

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
| 7 | Split cross-hub handoff into a follow-up. | This plan keeps package notices, current-member completion, dependency and archive admission, and coordinator restart recovery. The handoff thread carries Decision 5. | user |
| 8 | Reuse the existing post-verification card to show its withdrawn status and settled result. | Both labels already exist in the current layout. Skip a separate mockup for this copy-only change. | defaulted |

## Spec

### 1. Use current merge evidence for owned members

**Shared merge evidence:** Pull request merge notices ([#320](https://github.com/brilliantshine/wheelchair/pull/320)) has landed and is included in this branch. Use `viewer/app/completion-merges.js`'s canonical completion and `isMerged`, and the progress handling in `viewer/app/status.js`. Those own current Done/import identity, accepted head evidence, merge-sweep attribution, legacy matching, and the existing visible progress stage.

- Use a single owned-member check in package item status, finish recompute, opening dependent items, and coordinator archive admission. Start with the current Done/import boundary and use Pull request merge notices' current-boundary merge result, including its legacy handling. Reject unscoped PR-level URL markers as evidence for package admission. Keep any attributable legacy fallback that the shared helper accepts. Treat unretracted active progress newer than the boundary as open work through build, verifying and verified. Use the shared active-progress check and use persisted card order to settle equal timestamps if the prerequisite does not already do so. An unretracted post-verification card newer than the current Done/import boundary is also open work, whether running, finished, or skipped. Resolving or skipping a check for new work leaves it open until the replacement Done is accepted. A same-head rerun with no active newer progress is a recheck of existing work and does not reopen the package. Compare the accepted single head, or the full repository commit map on the settled post-verification attached to the current multi-repo Done, including omitted repositories. If the Done names all repositories, its PR heads can supply the full map. Require a positive full match. With an omitted repository lacking baseline evidence, the settled check stays open unless a replacement Done is accepted or the lead withdraws it after confirming no pending work. While newer work is open, show an open stage in package views even if a previous merge remains visible in ordinary thread history. For a settled check with no newer progress use “Awaiting Done” in the existing stage label. Retracting newer work restores the underlying completion only when no other newer work remains. When the user drops reopened work, allow the member lead to retract a finished or skipped post-verification card that is newer than the last Done and is unbound to any accepted Done. Use the existing retract card and reason, keep Finished or Skipped visible on the withdrawn card alongside the existing withdrawal reason, and leave other answered cards and cards bound to an accepted Done under the existing rules. Document this lead action in the post-verification and retract rules.
- Keep archive eligibility for archived members and carried outcomes for away members. Archived-only is enough for package finish and coordinator archive and still does not satisfy a dependency that requires a merged member. Dependencies block admission of new work while reopened, and existing opened work keeps running.
- Share the first-start gate for package members across package open, package restart and any other existing path that can start an unopened package stub. After slow setup and provider preflight, check the current coordinator roadmap, stop state and prerequisite members under the same write serialization that persists the first lead session. A prerequisite reopen committed before admission blocks the first start. A persisted first lead session counts as admission, including a waiting session created for an unavailable provider. Leave a blocked stub available for a later retry without starting or queuing a lead. A roadmap link to a stub with no first session does not make the item started. Allow Collin to edit or drop it under the existing roadmap confirmation flow. If the item is removed or materially edited, detach the old provisional stub by removing the roadmap link while retaining the old record’s package ownership. Treat the coordinator’s current item link as authoritative: an unmatched provisional stub cannot start or appear as a current package member for coordinator member actions, including after restart. Ignore both linked and unlinked provisional stubs with no admitted lead in the coordinator archive guard. Keep stored thread records intact. Protect a racing first start and roadmap edit with the same admission serialization so an admitted member stays protected from removal. Once admitted, preserve existing retry and restart behavior. All entry points for first start take the coordinator lock before taking the member lock or starting preflight, reusing it where already held. This serializes first start with coordinator archive and stop, including the machine archive request. Member progress saves do not require that coordinator lock. After archive wins, first start rechecks and refuses on a stopped or archived coordinator. Update the coordinator roadmap-edit and member admission instructions.

### 2. Reconcile the coordinator from saved state

- Persist pending reconciliation in the same atomic write as any change that can affect the package's finish or which unopened items can start. Cover both member write paths and coordinator writes for roadmap edits, confirmation, and carried outcomes. Include member ownership, archive, completion identity, current merge evidence and newer work as inputs to the current coordinator; cross-hub handoff operations and file formats are outside this change. Store private reconciliation fields on the thread outside the exported `package` object and its roadmap items. Leave a pending change intact across unrelated writes. When member changes supersede one another, retain evidence of a saved transition out of completion until its coordinator consumes it. A reopen followed by a retraction or an already-merged replacement Done must invalidate the earlier finish even when reconciliation sees only the final eligible state. A replacement Done with a materially different accepted PR set or head also supersedes the prior finish when it is already merged and no newer progress was posted. Compare the individual repo, URL and accepted head entries without regard to their array order. A repost with identical entries and no intervening work keeps the same finish identity, including during a temporary refresh of merge evidence. Use the current boundary for live admission while evidence is pending and retain the prior finish identity so that reobserving the same work restores it without another notice. A definitive conflicting result or saved reopened work invalidates it.
- Promptly process pending work after releasing the source lock. Retry at startup and on the existing periodic sweep. Under the coordinator lock, invalidate any superseded finish and apply the existing confirmed-roadmap finish rule. Use the member view from the shared thread-write commit serialization for the final decision and write, including notice derivation. A member change committed first must affect that decision. Re-read or revalidate the view there and retry a stale calculation before publishing a finish. Persist the consumed invalidation identity with the resulting finish state so a crash after that write cannot invalidate the new finish on replay. Clear a source mark only after that succeeds and only if it still names the processed change. Never take the coordinator lock while holding the member lock.
- Keep package status and closing-card checks correct before a pending refresh runs. Require new `package_done` submissions to carry the exact `finished_at` observed in `package status`. Check that identity against the current finish at the serialized card save, and refuse a stale summary with a request to refresh status. Bind archive eligibility to the same identity. Retain historical closing cards without the field only for the finish they already closed on upgrade, and never use their time to close another finish. Relay `package_done` synchronously through the machine like Done, so a hub outage produces a retryable error and a refused identity reaches the caller instead of an optimistic queued receipt. Update the coordinator role and card contract, and direct an already running coordinator with old instructions to refresh them when refusing a missing field. Update the machine relay tests for outage, refusal and success. Before coordinator archive, reconcile pending finish state under the coordinator lock and then require the current closing card whenever its confirmed roadmap is fully eligible, including when it had no finish stamp before the request. Do any slow preparation first and repeat the package checks at archive dispatch using a member view under the shared write serialization. A reopen saved before dispatch prevents archive. Begin the archive dispatch at that serialized admission point, then release the serialization before waiting for the machine response. On startup, clear validly identified stale finishes already present at upgrade, including a member with newer work or a superseded completion. Also check those stamps before a relevant write can restore eligibility. Keep valid historical finishes, including preserved records still awaiting the prerequisite's upgrade verification, and avoid generating historical notices while establishing the baseline. A genuinely new completion after an invalidated finish uses a fresh boundary.
- Keep existing member messages to the coordinator. Reconciliation also queues a wake-up when a previously blocked unopened item becomes eligible on a confirmed, unstopped roadmap even when no member message fires. If a pending dependency change made an unopened item temporarily ineligible and it is eligible again on refresh, wake the coordinator even if the prior reconciled view also listed it as eligible. Persist the wake-up and the existing package finish queue entry with their resulting coordinator state when a lead exists, then use existing queue delivery. A retried refresh must not enqueue the same transition again. Recompute succeeds independently of delivery and ordinary member-event deduplication. Existing members already opened keep running.

### 3. Show one assistant notice per package finish

- In the existing notice derivation, use the coordinator as the source and its newly set `finished_at` as the identity. Use “Package finished” or “Package stopped” when the coordinator already has the stop flag. Keep the existing stop behavior, including a stop with unopened items producing no finish transition on its own. The closing card adds no notice. A reopened package finishing again gets a fresh timestamp and notice.
- Keep the existing opt-in, notice history, deduplication, chat links, unread behavior, and privacy. Admit the notice in the serialized write that sets the finish timestamp. Enabling the assistant, restarting the hub, replaying a save, closing the package, or archiving an already finished package creates no duplicate or historical notice. Leave individual or package-member Done notices and coordinator requests on their existing paths.
- Update the assistant, Threads Archive and Review and verification guide answers and their index entries, including the source references affected by the change. Update the canonical coordinator rules for newly eligible work and for archive admission using current evidence for owned members and carried outcomes for away members.

### Validation

- `node --test viewer/test/app-packages.test.js viewer/test/app-merged.test.js`
  - Cover package decisions with stale single-repo and multi-repo evidence, reused primary PR URLs, equal-time card ordering, and a new Done already merged. Cover a changed already-merged Done with no progress, an unchanged repost whose evidence needs refreshing, a reordered multi-repo repost, and a reopen committing between the read and finish write. Exercise reopened build, verifying, Verified, newer post-verification through Resolve and Skip even without progress, withdrawal after each, same-head Resolve and Skip for single- and multi-repo completions, including a changed omitted repository, refusal to retract a check attached to an accepted Done, dependency admission and coordinator archive through their normal event routes. Pause provider preflight, save a prerequisite reopen, and assert no first session is saved through either Open or Restart on an unopened stub. Check later admission after settlement, editing and dropping a linked stub with no first session, detached stub refusal after restart, and restarts for already admitted members. Save a reopen during remote archive preparation and assert archive is refused. Check a provisional member does not block archive and that a first start waiting on an in-flight archive fails after archive succeeds. Assert that observing an earlier merge while newer progress is pinned leaves the package open. Retain archived and away cases.
  - Restart an isolated hub after saving a relevant member change and before coordinator recompute. Cover a pending mark during startup and retry, and a second member change while a mark is being processed. Check a rapid reopen and retraction behind the coordinator lock, stale pre-upgrade finishes alongside valid historical ones, roadmap confirmation interrupted before recompute, one coordinator wake-up when a dependency becomes eligible again, and no duplicate finish on replay. Submit a delayed closing summary from the earlier finish after a re-finish and assert it cannot close the new finish or permit archive.
- `node --test viewer/test/app-handoff-restart.test.js viewer/test/protocol-rules.test.js machine/test/name-guard.test.js`
  - Retain ordinary handoff startup behavior while exercising the updated withdrawal and coordinator instructions. Use the existing machine suite for synchronous closing-card relay coverage.
- `npm --prefix viewer run test:browser -- app-packages.spec.js app-post-verify.spec.js`
  - Update package count and member state expectations for reopened and unattributed-marker cases. Check the withdrawn post-verification card still shows Finished or Skipped and the package shows a newer settled check as awaiting Done. Reuse the existing card and layout.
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

### Round 6 — 2026-12-05
**Lanes:** Intent GPT / gpt-6.2-sol. Mechanics GPT / gpt-6.2-sol. Cross-family: no.

**Changed since Round 5:** Cross-hub handoff moved to a user-approved follow-up. This Spec retains package notices, current owned-member checks, dependency and archive admission, local restart recovery, and existing away outcomes. The shared merge code from #320 is now in the review worktree.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | major | A prerequisite can reopen after the initial open check and before the first start. | upheld | Check atomically with first-session admission. |
| Mechanics | minor | The URL wording could exclude a valid attributable legacy fallback. | upheld | Keep shared legacy evidence and reject unscoped markers. |
| Mechanics | minor | Package browser fixtures expect superseded status. | upheld | Update and run the focused browser suite. |
| Mechanics | minor | The verification guide needs to cover Skip and withdrawal. | upheld | Update the guide answer and index. |
| Intent | major | Open or Restart can start a previously unopened dependent from stale evidence. | upheld | Use one first-start gate and retain admitted work. |
| Intent | minor | Recovery fields inside the package would change the handoff format. | upheld | Keep them private on the thread. |
| Intent | minor | Withdrawal hides the settled result in the current renderer. | upheld | Keep the result and withdrawal reason visible. |
| Intent | minor | Document when Skip leaves a reopened member open. | upheld | Update the guide answer and index. |

### Round 7 — 2026-12-05
**Lanes:** Intent GPT / gpt-6.2-sol. Mechanics GPT / gpt-6.2-sol. Cross-family: no.

**Changed since Round 6:** Serialize prerequisite validation with the first lead-session write for Open and Restart. Clarify legacy evidence and private storage, and include visible check history, browser coverage, and the verification guide.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | major | A provisional unopened stub can prevent roadmap edits. | upheld | Keep it editable until the first session is admitted. |
| Intent | major | A delayed closing summary can close the wrong finish. | upheld | Bind the summary to the finish identity the coordinator read. |
| Mechanics | major | A delayed closing summary can authorize archive after re-finish. | upheld | Match the submitted finish identity at the card write. |
| Mechanics | major | A same-head recheck can leave the package open without a new Done. | upheld | Keep existing completion for same-head reruns without newer progress. |
| Mechanics | minor | A package can show Merged for a member awaiting its new Done. | upheld | Show its open stage in the existing package row. |

### Round 8 — 2026-12-05
**Lanes:** Intent GPT / gpt-6.2-sol. Mechanics GPT / gpt-6.2-sol. Cross-family: no.

**Changed since Round 7:** Provisional stubs stay editable, closing summaries bind to a finish, same-head reruns preserve existing completion, and open rows identify work awaiting Done.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | major | Provisional records can block coordinator archive. | upheld | Require a first admitted lead before a provisional stub can block. |
| Intent | major | A same-head comparison can omit changed work in another repository. | upheld | Require a full saved repository map for a multi-repo rerun. |
| Intent | major | The spool can hide a closing-summary refusal after outage. | upheld | Relay closing cards synchronously and return the explicit refusal. |
| Intent | minor | Canonical roadmap instructions still treat a link as starting work. | upheld | Update the coordinator rule. |
| Mechanics | major | An unopened linked stub can block archive. | upheld | Count admitted work rather than provisional stubs. |
| Mechanics | major | An archive dispatch can race a browser first start. | upheld | Use the coordinator lock for both with coordinator-before-member order. |
| Mechanics | major | A detached stub can still be acted on or opened. | upheld | Retain package ownership and require the current roadmap link. |
| Mechanics | minor | Canonical rule 4 still disallows provisional edits. | upheld | Document editability up to first admission. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
| Existing assistant notice derivation and projection | partial | viewer/app/assistant-notices.js:18, viewer/app/chat.js:155 | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
