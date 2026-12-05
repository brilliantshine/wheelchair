---
slug: package-finish-notices
status: ready-for-review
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

## Spec

### 1. Use current merge evidence for owned members

**Prerequisite:** Build and verify on top of the landed Pull request merge notices work, tracked by thread `b614c16d6c5f` and `docs/plans/assistant-pr-merge-notices/PLAN.md` on `wc/b614c16d6c5f`. Its Spec items 1–3 own completion identity, accepted head evidence, merge-sweep attribution, legacy matching, and visibility of newer progress. Plan review can proceed against that contract. Before starting implementation, bring the landed change into this branch and confirm the helpers and test fixtures match the contract.

- Use a single owned-member check in package item status, finish recompute, opening dependent items, and coordinator archive admission. Start with the current Done/import boundary and use Pull request merge notices' current-boundary merge result, including its legacy handling. Reject the raw PR-level URL marker as evidence for package admission. Treat unretracted active progress newer than the boundary as open work through build, verifying and verified. Use the shared active-progress check and use persisted card order to settle equal timestamps if the prerequisite does not already do so. Reuse the existing running post-verification status precedence where it identifies newer work even before a replacement Done. A new Done closes superseded progress, and retraction restores the underlying completion if no newer active work remains.
- Keep archive eligibility for archived members and carried outcomes for away members. Archived-only is enough for package finish and coordinator archive and still does not satisfy a dependency that requires a merged member. Dependencies block admission of new work while reopened, and existing opened work keeps running.

### 2. Reconcile the coordinator from saved member state

- In both thread persistence paths, mark relevant changes to a member in the same atomic write as the state change. Compare saved versus incoming package ownership, archive status, completion boundary, current merge evidence and whether newer active progress or newer running post-verification exists. A build-to-verifying update that keeps the member open needs no new mark. Ensure the marker identifies the change so an unrelated save preserves it and a newer change supersedes it.
- Promptly reconcile after relevant source writes, outside the member lock. Also retry outstanding work at startup and on the existing periodic sweep. Under the coordinator lock, read current member records and recompute the confirmed roadmap's existing finish rule. A package that has reopened clears its finished state. Preserve existing member event messages to the coordinator, and keep recompute independent of their delivery and once-only deduplication. Avoid holding a member lock while acquiring a coordinator lock. Clear consumed marks only after the coordinator write succeeds, comparing the mark under the member lock so a newer mark survives. Keep existing handoff and away-member eligibility. Where a carried member outcome is changed on the coordinator record itself, save the outcome and resulting finish state together or leave durable work on that record for the same retry path. Startup recovers pending persisted work and leaves historical finished records alone.
- Keep coordinator finish and archive gates tied to the current calculation even while a refresh is outstanding. Persist a finish and the existing coordinator completion queue entry together when a lead exists, then deliver via the existing queue mechanism. When reconciliation finds unchanged finished state, do not enqueue it again.

### 3. Show one assistant notice per package finish

- In the existing notice derivation, use the coordinator as the source and its newly set `finished_at` as the identity. Use “Package finished” or “Package stopped” when the coordinator already has the stop flag. Keep the existing stop behavior, including a stop with unopened items producing no finish transition on its own. The closing card adds no notice. A reopened package finishing again gets a fresh timestamp and notice.
- Keep the existing opt-in, notice history, deduplication, chat links, unread behavior, and privacy. Admit the notice in the serialized write that sets the finish timestamp. Enabling the assistant, restarting the hub, replaying a save, closing the package, or archiving an already finished package creates no duplicate or historical notice. Leave individual or package-member Done notices and coordinator requests on their existing paths.
- Update the assistant user guide and its index, including the source references affected by the change.

### Validation

- `node --test viewer/test/app-packages.test.js viewer/test/app-merged.test.js`
  - Cover package decisions with stale single-repo and multi-repo evidence, reused primary PR URLs, equal-time card ordering, and a new Done already merged. Exercise reopened build, verifying, Verified, newer running post-verification, retraction, dependency admission and coordinator archive through machine event routes. Assert that observing an earlier merge while newer progress is pinned leaves the package open. Retain archived and away cases.
  - Restart an isolated hub after saving a relevant member change and before coordinator recompute. Cover a pending mark during startup and retry, and a second member change while a mark is being processed. Check the current coordinator result, durable recovery, and no duplicate finish on replay.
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

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
| Existing assistant notice derivation and projection | partial | viewer/app/assistant-notices.js:18, viewer/app/chat.js:155 | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
