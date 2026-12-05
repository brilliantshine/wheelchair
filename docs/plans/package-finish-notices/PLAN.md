---
slug: package-finish-notices
status: planning
created: 2026-12-05
---

# Package finish notices

**Idea:** [IDEA.md](IDEA.md). [MAP.md](MAP.md) traces the current hub paths.

## Open Questions

### Q1: Overlap with b614c16d6c5f (Pull request merge notices): who builds the shared merge checks?

- **Context:** Both threads need to match a merge to the current Done card and keep newer progress visible. The package notice also needs that check to decide whether dependencies and archiving are ready.
- **Options:** Keep the shared changes in this plan, or have Pull request merge notices build them first and use them here.
- **Recommendation:** Let Pull request merge notices build the shared completion check and sweep changes first. Keep package decisions, recovery, and finish notices in this plan.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use the thorough planning mode. | Collin selected Thorough. | user |
| 2 | Reuse the existing assistant notice and package layouts. Skip mockups for this copy-only change. | The package title, link, and notice text use the existing chat notice row. | defaulted |
| 3 | Keep the original finish and stop rules. | The split keeps the parent draft's behavior for stopped packages and uses the existing finish transition. | adopted |

## Spec

### 1. Use current merge evidence for owned members

- Use a single owned-member check in package item status, finish recompute, opening dependent items, and coordinator archive admission. Start with the current unretracted Done card, or the imported Done boundary. Treat active unretracted progress newer than that boundary as open work from build through verification, including verified progress, until superseded by a new Done or withdrawn. Use persisted card order to settle equal timestamps between cards. Without newer progress, require merge evidence tied to the current boundary. Use boundary/card identity and URL or PR set as applicable. For older saved records, use matching merge cards and timestamps at or after the Done/import boundary, or the matching complete multi-repo head and all-MERGED PR states. Older evidence or a URL match alone cannot satisfy a later Done on the same URL. Preserve valid older records with current evidence from their existing merge cards.
- Use the same completion identity when selecting merge-sweep candidates and checking the result under the member lock. A result for a superseded Done is discarded. Poll a new boundary even if it reuses a previously noticed URL or the same primary PR. Verify every PR in a multi-repo completion. Keep the existing merge-card and state updates, binding new evidence to the boundary, and preserve an active progress pin newer than the merge's Done boundary.
- Keep archive eligibility for archived members and carried outcomes for away members. Archived-only is enough for package finish and coordinator archive and still does not satisfy a dependency that requires a merged member. Dependencies block admission of new work while reopened, and existing opened work keeps running.

### 2. Reconcile the coordinator from saved member state

- In both thread persistence paths, mark relevant changes to a member in the same atomic write as the state change. Compare saved versus incoming package ownership, archive status, completion boundary, current merge evidence and whether newer active progress exists. A build-to-verifying update that keeps the member open needs no new mark. Ensure the marker identifies the change so an unrelated save preserves it and a newer change supersedes it.
- Promptly reconcile after relevant source writes, outside the member lock. Also retry outstanding work at startup and on the existing periodic sweep. Under the coordinator lock, read current member records and recompute the confirmed roadmap's existing finish rule. A package that has reopened clears its finished state. Preserve existing member event messages to the coordinator, and keep recompute independent of their delivery and once-only deduplication. Avoid holding a member lock while acquiring a coordinator lock. Clear consumed marks only after the coordinator write succeeds, comparing the mark under the member lock so a newer mark survives. Account for handoff and away-member updates through their existing ownership and recompute paths. Synthetic startup scans of finished packages are outside scope.
- Keep coordinator finish and archive gates tied to the current calculation even while a refresh is outstanding. Persist a finish and the existing coordinator completion queue entry together when a lead exists, then deliver via the existing queue mechanism. When reconciliation finds unchanged finished state, do not enqueue it again.

### 3. Show one assistant notice per package finish

- In the existing notice derivation, use the coordinator as the source and its newly set `finished_at` as the identity. Use “Package finished” or “Package stopped” when the coordinator already has the stop flag. Keep the existing stop behavior, including a stop with unopened items producing no finish transition on its own. The closing card adds no notice. A reopened package finishing again gets a fresh timestamp and notice.
- Keep the existing opt-in, notice history, deduplication, chat links, unread behavior, and privacy. Admit the notice in the serialized write that sets the finish timestamp. Enabling the assistant, restarting the hub, replaying a save, closing the package, or archiving an already finished package creates no duplicate or historical notice. Leave individual or package-member Done notices and coordinator requests on their existing paths.
- Update the assistant user guide and its index, including the source references affected by the change.

### Validation

- `node --test viewer/test/app-packages.test.js viewer/test/app-merged.test.js`
  - Cover stale single-repo and multi-repo merge evidence, reused PR URLs, equal-time card ordering, a new done boundary already merged, and a superseded merge-poll response. Exercise reopened build, verifying, verified, retraction, dependency admission, coordinator archive and preserved pinned progress through machine event routes. Retain archived and away cases.
  - Restart an isolated hub after saving a relevant member change and before coordinator recompute. Cover a pending mark during startup and retry, and a second member change while a mark is being processed. Check the current coordinator result, durable recovery, and no duplicate finish on replay.
- `node --test viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-thread-list.test.js`
  - Cover coordinator-sourced finish text, stopped with unopened work, stopped then genuinely finished, re-finish, disabled interval, historical records on startup, closing-card replay, existing member Done notices, notice visibility and no private fields in public thread payloads.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
| Existing assistant notice derivation and projection | partial | viewer/app/assistant-notices.js:18, viewer/app/chat.js:155 | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
