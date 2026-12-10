---
slug: viewer-scan-thrash
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-10
---

# Stop the viewer re-reading every thread

**Idea:** `IDEA.md`. **Map:** `MAP.md` (and `docs/maps/viewer-thread-scans.md`).

## Open Questions

(none yet; first Spec draft in progress)

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode two-part, chosen before PLAN.md existed. | Production is burning; the long tail of callers can follow. | user |
| 2 | Session -> thread lookup parses the thread id out of the session name (`wc-<threadId>-...`), confirms the session is in that thread, and falls back to an in-memory name index; never a full scan. | Names already carry the id; the index covers any name that does not. | defaulted |
| 3 | The 60 s `waitTimer` jobs (pollWaiting, releaseLimits, retryWaiting, pollMerged, expireCommands, packages.reconcileAll) work from narrow candidate sets (ThreadWork buckets or the polling projection) and never open archived threads or threads with nothing to check; no per-thread `hub.thread(id)` loop over all threads. | Map: these drive most of the reads; the data they test is already in the scan result or projection. | defaulted |
| 4 | Large hidden `sent` entries (measured on hearth: restart/succession context messages of 0.7-1.4 MB each, 5 MB of the 7.7 MB `7cbb5fd6db18.json`) move their bodies out of the thread file; `sent` also gets a byte bound, not only the 500-entry count. Nothing a user can see today is dropped. | Hearth measurement; IDEA constraint on chat history. | defaulted |
| 5 | Ended sessions' bulky fields (steps, turns and similar) leave the main thread file, kept where the Agents screen and history can still load them on demand. | Sessions are the other large record; ended ones are never needed on hot paths. | defaulted |
| 6 | Hot callers listed in MAP.md's "Hot paths" and "Timers" tables are in scope; startup-only, one-off and fallback callers go to Deferred. | Two-part mode. | defaulted |

## Spec

(first draft pending)

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
