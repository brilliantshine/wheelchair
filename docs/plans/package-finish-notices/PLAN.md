---
slug: package-finish-notices
status: implementing
created: 2026-12-05
---

# Package finish notices

**Idea:** [IDEA.md](IDEA.md). [MAP.md](MAP.md) traces the current hub paths.

## Open Questions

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
| 9 | Record a dependent’s first start before provider setup. | Collin chose the point where Wheelchair can check current prerequisites and save that it accepted Open. Later reopens still hold unadmitted parts. | user |

## Spec

### 1. Use current merge evidence for owned members

**Shared merge evidence:** Pull request merge notices ([#320](https://github.com/brilliantshine/wheelchair/pull/320)) has landed and is included in this branch. Use `viewer/app/completion-merges.js`'s canonical completion and `isMerged`, and the progress handling in `viewer/app/status.js`. Those own current Done/import identity, accepted head evidence, merge-sweep attribution, legacy matching, and the existing visible progress stage.

- Use a single owned-member check in package item status, finish recompute, opening dependent items, and coordinator archive admission. Start with the current Done/import boundary and use Pull request merge notices' current-boundary merge result, including its legacy handling. Reject unscoped PR-level URL markers as evidence for package admission. Keep any attributable legacy fallback that the shared helper accepts. Treat unretracted active progress newer than the boundary as open work through build, verifying and verified. Use the shared active-progress check and use persisted card order to settle equal timestamps if the prerequisite does not already do so. An unretracted post-verification card newer than the current Done/import boundary is also open work, whether running, finished, or skipped. Resolving or skipping a check for new work leaves it open until the replacement Done is accepted. A same-head rerun with no active newer progress is a recheck of existing work and does not reopen the package. Compare the accepted single head, or the full repository commit map on the settled post-verification attached to the current multi-repo Done, including omitted repositories. If the Done names all repositories, its PR heads can supply the full map. Require a positive full match. With an omitted repository lacking baseline evidence, the settled check stays open unless a replacement Done is accepted or the lead withdraws it after confirming no pending work. While newer work is open, show an open stage in package views even if a previous merge remains visible in ordinary thread history. For a settled check with no newer progress use “Awaiting Done” in the existing stage label. Retracting newer work restores the underlying completion only when no other newer work remains. When the user drops reopened work, allow the member lead to retract a finished or skipped post-verification card that is newer than the last Done and is unbound to any accepted Done. Use the existing retract card and reason, keep Finished or Skipped visible on the withdrawn card alongside the existing withdrawal reason, and leave other answered cards and cards bound to an accepted Done under the existing rules. Document this lead action in the post-verification and retract rules.
- Keep archive eligibility for archived members and carried outcomes for away members. Archived-only is enough for package finish and coordinator archive and still does not satisfy a dependency that requires a merged member. Dependencies block admission of new work while reopened, and existing opened work keeps running.
- Use the first accepted start as the admission point. For a not-yet-linked item, keep the quick prerequisite check before preparing a local stub, then validate the current confirmed roadmap, coordinator stop/archive state and prerequisites in the same serialized coordinator write that links the stub to the roadmap. Persist the link before provider selection, preflight or machine session calls. The link records admission even if startup then waits or fails. A member save committed before that write affects admission. If the prerequisite reopens after admission, leave the admitted part alone and block other unopened dependents. An existing linked part whose startup was interrupted or failed can retry through Open or Restart without rechecking prerequisites or waiting for confirmation of a newer roadmap revision. Continue enforcing coordinator stop/archive, member archive and ownership admission. Update the coordinator restart instructions to try admitted parts first even if a prerequisite reopened, and to wait on prerequisites only for unlinked items. Existing saved roadmap links continue to count as past admissions.
- Keep coordinator Open, roadmap edits, stop and archive ordered by the coordinator lock, acquired before any member lock. A linked, unarchived member that has not merged blocks coordinator archive even if its session is still waiting, failed, or absent. An unlinked stub left by refused admission or interruption does not block archive, appear as a current package member, or show on the project Board. Require the coordinator's current item link at every entry point that starts a package stub or acts on it for the coordinator. Retain the unlinked record's package ownership so it cannot bypass the package gate. An item without a saved link remains editable and droppable. Reuse the existing coordinator start retry for a linked stub where startup never began.

- For a package member, a replacement multi-repo Done that binds a newer settled check for reopened work gets a new boundary even if its visible Done fields match the previous card. Preserve replay by delivery and for a retry that would bind the same check. A check that meets the same-commit rerun rule above, including no active newer progress, leaves the current replay behavior alone. Update the lead rules so a package member with a settled check for new work posts the replacement Done even when the prior card names the same PR heads.

### 2. Reconcile the coordinator from saved state

- Persist pending reconciliation in the same atomic write as any change that can affect the package's finish or which unopened items can start. Cover both member write paths and coordinator writes for roadmap edits, confirmation, and carried outcomes. Include member ownership, archive, completion identity, current merge evidence and newer work as inputs to the current coordinator; cross-hub handoff operations and file formats are outside this change. Store private reconciliation fields on the thread outside the exported `package` object and its roadmap items. Leave a pending change intact across unrelated writes. When member changes supersede one another, retain evidence of a saved transition out of completion until its coordinator consumes it. A reopen followed by a retraction or an already-merged replacement Done must invalidate the earlier finish even when reconciliation sees only the final eligible state. A replacement Done with a materially different accepted PR set or head also supersedes the prior finish when it is already merged and no newer progress was posted. Compare the individual repo, URL and accepted head entries without regard to their array order. A repost with identical entries and no intervening work keeps the same finish identity, including during a temporary refresh of merge evidence. Use the current boundary for live admission while evidence is pending and retain the prior finish identity so that reobserving the same work restores it without another notice. A definitive conflicting result or saved reopened work invalidates it.
- Promptly process pending work after releasing the source lock. Retry at startup and on the existing periodic sweep. Under the coordinator lock, invalidate any superseded finish and apply the existing confirmed-roadmap finish rule. Use the member view from the shared thread-write commit serialization for the final decision and write, including notice derivation. A member change committed first must affect that decision. Re-read or revalidate the view there and retry a stale calculation before publishing a finish. Persist the consumed invalidation identity with the resulting finish state so a crash after that write cannot invalidate the new finish on replay. Clear a source mark only after that succeeds and only if it still names the processed change. Never take the coordinator lock while holding the member lock.
- Keep package status and closing-card checks correct before a pending refresh runs. Require new `package_done` submissions to carry the exact `finished_at` observed in `package status`. Check that identity against the current finish at the serialized card save, and refuse a stale summary with a request to refresh status. Bind archive eligibility to the same identity. Retain historical closing cards without the field only for the finish they already closed on upgrade, and never use their time to close another finish. Relay `package_done` synchronously through the machine like Done, so a hub outage produces a retryable error and a refused identity reaches the caller instead of an optimistic queued receipt. Update the coordinator role and card contract, and direct an already running coordinator with old instructions to refresh them when refusing a missing field. Update the machine relay tests for outage, refusal and success. Before coordinator archive, reconcile pending finish state under the coordinator lock and then require the current closing card whenever its confirmed roadmap is fully eligible, including when it had no finish stamp before the request. Do any slow preparation first and repeat the package checks at archive dispatch using a member view under the shared write serialization. A reopen saved before dispatch prevents archive. Begin the archive dispatch at that serialized admission point, then release the serialization before waiting for the machine response. On startup, clear validly identified stale finishes already present at upgrade, including a member with newer work or a superseded completion. Also check those stamps before a relevant write can restore eligibility. Keep valid historical finishes, including preserved records still awaiting the prerequisite's upgrade verification, and avoid generating historical notices while establishing the baseline. A genuinely new completion after an invalidated finish uses a fresh boundary.
- Keep existing member messages to the coordinator. Reconciliation also queues a wake-up when a previously blocked unopened item becomes eligible on a confirmed, unstopped roadmap even when no member message fires. If a pending dependency change made an unopened item temporarily ineligible and it is eligible again on refresh, wake the coordinator even if the prior reconciled view also listed it as eligible. Persist the wake-up and the existing package finish queue entry with their resulting coordinator state when a lead exists, then use existing queue delivery. A retried refresh must not enqueue the same transition again. Recompute succeeds independently of delivery and ordinary member-event deduplication. Existing members already opened keep running.

### 3. Show one assistant notice per package finish

- In the existing notice derivation, use the coordinator as the source and its newly set `finished_at` as the identity. Use “Package finished” or “Package stopped” when the coordinator already has the stop flag. Keep the existing stop behavior, including a stop with unopened items producing no finish transition on its own. The closing card adds no notice. A reopened package finishing again gets a fresh timestamp and notice.
- Keep the existing opt-in, notice history, deduplication, chat links, unread behavior, and privacy. Admit the notice in the serialized write that sets the finish timestamp. Enabling the assistant, restarting the hub, replaying a save, closing the package, or archiving an already finished package creates no duplicate or historical notice. Leave individual or package-member Done notices and coordinator requests on their existing paths.
- Update the assistant, Threads Archive and Review and verification guide answers and their index entries, including the source references affected by the change. Update the canonical coordinator rules for newly eligible work and for archive admission using current evidence for owned members and carried outcomes for away members.

The coordinator reads the saved member state when it reconciles. An open member keeps the package open. When the confirmed roadmap qualifies, the same write records the finish and, when enabled, the assistant notice.

```mermaid
flowchart TD
  A["Member opens new work, posts Done, merges, or withdraws progress"] --> B["Wheelchair checks the current Done and any newer work"]
  B --> C{"Is the roadmap confirmed and every part merged or archived?"}
  C -- No --> D["The package remains open"]
  C -- Yes --> E["Wheelchair records the package finish"]
  E --> F["The personal assistant shows one notice if enabled"]
```

### Validation

- `node --test viewer/test/app-packages.test.js viewer/test/app-merged.test.js`
  - Cover package decisions with stale single-repo and multi-repo evidence, reused primary PR URLs, equal-time card ordering, and a new Done already merged. Cover a changed already-merged Done with no progress, an unchanged repost whose evidence needs refreshing, a reordered multi-repo repost, and a reopen committing between the read and finish write. Exercise reopened build, verifying, Verified, newer post-verification through Resolve and Skip even without progress, withdrawal after each, same-head Resolve and Skip for single- and multi-repo completions, including a changed omitted repository, a replacement Done with the same visible fields that binds the new check, replay of that submission, refusal to retract a check attached to an accepted Done, dependency admission and coordinator archive through their normal event routes. Save a prerequisite reopen before the admission write and verify it blocks admission without a saved link. Save a reopen during provider preflight and verify it leaves that already admitted start intact while holding the next unadmitted item. Exercise a restart after the link is saved but before setup starts while the prerequisite stays reopened, and a saved unlinked stub that cannot start, appear on the Board or prevent roadmap edits. Save a reopen during remote archive preparation and assert archive is refused. Check that an unlinked stub does not block archive, a linked part still starting blocks archive, and an Open waiting on an in-flight archive fails after archive succeeds. Assert that observing an earlier merge while newer progress is pinned leaves the package open. Retain archived and away cases.
  - Restart an isolated hub after saving a relevant member change and before coordinator recompute. Cover a pending mark during startup and retry, and a second member change while a mark is being processed. Check a rapid reopen and retraction behind the coordinator lock, stale pre-upgrade finishes alongside valid historical ones, roadmap confirmation interrupted before recompute, one coordinator wake-up when a dependency becomes eligible again, and no duplicate finish on replay. Submit a delayed closing summary from the earlier finish after a re-finish and assert it cannot close the new finish or permit archive.
- `node --test viewer/test/app-handoff-restart.test.js viewer/test/protocol-rules.test.js machine/test/name-guard.test.js machine/test/service.test.js`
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

### Round 9 — 2026-12-05
**Lanes:** Intent GPT / gpt-6.2-sol. Mechanics Gemini / gemini-4-neon. Cross-family: yes.

**Changed since Round 8:** Collin chose to record first-start admission before provider setup. The coordinator link is the saved admission. Existing linked starts keep their retry behavior, and records never linked cannot start or block archive. Round 8 fixes for multi-repo reruns and closing-card delivery remain.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | major | A saved admission can still be skipped after restart. | upheld | Linked-start retries bypass prerequisite checks and the coordinator retries them after restart. |
| Intent | major | A replacement multi-repo Done can replay an older card despite a new check for reopened work. | upheld | Bind the new settled check to a new Done boundary and preserve true replays. |
| Intent | minor | A stub without a saved admission can show as a duplicate on the Board. | upheld | Hide unadmitted stubs there. |
| Mechanics | major | The current Open guard and restart rule still block linked retries. | upheld | Move the prerequisite check to first admission and spell out the restart path. |
| Mechanics | minor | The validation command omits the machine relay test file. | upheld | Include the targeted machine test file. |

### Round 10 — 2026-12-05
**Lanes:** Intent Claude / claude-opus-5-5. Mechanics Gemini / gemini-4-neon. Cross-family: yes.

**Changed since Round 9:** Saved starts are retried after restart without rechecking prerequisites. Unadmitted stubs stay off the Board. A replacement multi-repo Done binds a newer settled check for new work. Targeted relay validation names the machine test file.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Intent | minor | A same-head check can still follow reopened progress. | upheld | Use the rerun rule that also requires no active newer progress. |
| Intent | minor | A refused Open could repeatedly prepare an unused stub. | upheld | Keep the early prerequisite check before creating a stub. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
| Existing assistant notice derivation and projection | partial | viewer/app/assistant-notices.js:18, viewer/app/chat.js:155 | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Current member completion, verification withdrawal and closing-card submission (tricky) | viewer/app/{package-completion,status,cards,card}.js, viewer/test/app-merged.test.js | Standard / gemini-4-hydrogen | wc-882f95dd5cf9-worker | node --test viewer/test/app-merged.test.js | done |
| T2 | Durable reconciliation, owned package states, first-start admission and assistant finish notices (tricky) | viewer/app/{packages,state,hub,assistant-notices,chat}.js, viewer/test/{assistant,app-chat,app-thread-list}.test.js | Standard / gemini-4-hydrogen, then claude-sonnet-5-5 | wc-882f95dd5cf9-worker-7 | node --test viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-thread-list.test.js | done |
| T3 | Archive dispatch, restart and linked-stub visibility and guards (tricky) | viewer/app/{threads,routes,boards,project-lead-actions,sessions}.js | Standard / gemini-4-hydrogen | wc-882f95dd5cf9-worker-3 | node --test viewer/test/app-handoff-restart.test.js | done |
| T4 | Machine relay, browser display, coordinator and lead rules | machine/service.js, machine/test/{service,name-guard}.test.js, protocol/app/{coordinator,lead,cards-lead}.md, viewer/pages/, viewer/test/{protocol-rules.test.js,app-packages.spec.js,app-post-verify.spec.js} | Standard / gemini-4-hydrogen | wc-882f95dd5cf9-worker-4 | node --test viewer/test/protocol-rules.test.js machine/test/name-guard.test.js machine/test/service.test.js; npm --prefix viewer run test:browser -- app-packages.spec.js app-post-verify.spec.js | done |
| T5 | Exercise package recovery and admission and update the guide | viewer/test/app-packages.test.js, docs/guide/ | Standard / gemini-4-hydrogen, claude-sonnet-5-5, gpt-6.1-terra | wc-882f95dd5cf9-worker-8 | node --test viewer/test/app-packages.test.js | done |

## Log

- 2026-12-05: Ready check passed. The hub and machine service answered on the same installed commit, the thread's GPT login is available, and Codex preflight passed.
- 2026-12-05 — Choice: T1, member completion: hash order-independent serialized repo, URL and head tuples.
- 2026-12-05 — Choice: T1, closing submission: validate only newly accepted cards inside the shared write lock, using the view before the new closing summary.
- 2026-12-05 — Choice: T1, withdrawal: load status lazily in the card validator to avoid a dependency cycle.
- 2026-12-05 — T1 accepted (band: self): inspected the diff and re-ran app-merged.test.js, 29 passing. The serialized closing gate will also be tested after T2 lands.
- 2026-12-05 — The original worker sessions hit a provider cooldown. Retained and reviewed the committed implementation, saved the in-progress drafts, and dispatched fresh T2 and T5 briefs through the configured worker ladder.
- 2026-12-05 — Choice: T3, start guards: read the local coordinator snapshot inside the ordered locks and reuse the shared coordinator-before-member helper for waiting lead retries.
- 2026-12-05 — Choice: T3, provisional Board rows: reject manual placement and skip automatic placement until a link is saved.
- 2026-12-05 — T3 accepted (band: self): checked ownership and archive ordering, removed the nonserialized archive fallback, and ran the handoff, Board, project-lead and thread-list suites, 24 passing.
- 2026-12-05 — Choice: T4, display: use the existing accent style for Awaiting Done and retain the Finished or Skipped heading when withdrawn.
- 2026-12-05 — Choice: T4, browser coverage: replaced isolated projection shims with real backend assertions, including archive-only status and the coordinator roadmap count.
- 2026-12-05 — Choice: T4, coordinator rules: describe the wake-up by its ready items and preserve archive behavior for away items on an unfinished package.
- 2026-12-05 — T4 accepted (band: scout): review of the final worker diff plus my browser fixture fix. The 208 machine and protocol tests passed, and the integrated Playwright run passed 23 browser cases.
- 2026-12-05 — The Claude recovery sessions also entered a provider cooldown. Recovered T2 in the feature worktree from the reviewed implementation and its latest draft. Started T5 on the next available worker lane with both earlier drafts and the integrated commit.
- 2026-12-05 — Choice: T2, recovery: use the existing settings serialization and a fresh coordinator record from the thread file queue. The private record keeps separate invalidation and temporary dependency-block identities, and remembers the last finish time.
- 2026-12-05 — Choice: T2, upgrade baseline: retain an attributable equivalent stamp while merge evidence is refreshed. Check saved pre-upgrade work against the completion at the prior stamp. A baseline write does not emit a historical notice.
- 2026-12-05 — T2 accepted (band: self): reviewed the committed work and recovered the later draft after the provider cooldown. Serialized closing replay, the package-specific assistant scenarios, and thread-view checks passed in the 109-test run.
- 2026-12-05 — Choice: T5, test timing: use real package routes and saved data for admission, closing and restart. Control the finish serialization and source cleanup barriers explicitly to exercise the race order.
- 2026-12-05 — Choice: T5, guides: remap affected source references from the comparison commit, then review edited endpoints and the new guide text.
- 2026-12-05 — T5 accepted (band: self, recovered draft): fixed the blocked worker fixtures in the feature worktree. The package and merge suite passed all 89 tests, including the 20 package regressions.
