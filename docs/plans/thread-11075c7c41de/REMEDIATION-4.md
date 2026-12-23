# Remediation 4 (verification attempt 4)

Verifier `wc-11075c7c41de-verifier-4` (gpt) checked `82d4cf7f6bab4e15a991335d7dc7080e5b6d37de`: FAIL.

## Gaps, verbatim

1. GAP: Check once built #1 — Target plan-slug discovery can hold the cold overview past the ten-second transport deadline. The isolated probe was still waiting at 10.107 seconds. The waiting card ID and `history.status: unavailable` arrived after discovery was released. `listThreads` awaits slug discovery before invoking the budgeted status lookup. `viewer/app/routes.js:1191`, `viewer/app/project-lead-overview.js:178`
2. GAP: Busy thread detail reads — Validating optional cached history still scans the hub's entire thread set. The isolated warm-cache probe counted 23 additional thread-record polls during the history proof, including 20 unrelated threads. The cache proof calls the delegation lookup, which enumerates all polling records before filtering them. `viewer/app/chat-cache.js:319`, `viewer/app/project-delegation.js:488`, `viewer/app/state.js:839`

## Triage

- Gap 1: **rare path** (a hung local git or filesystem during slug discovery; the verifier used a stub that never settles). The lead agreed. It is recorded in PLAN.md Accepted Risks #2.
- Gap 2: **must-fix**, the lead's decision: the Spec excludes unbounded fan-out in optional history validation. This is the first fix attempt for this gap.

## R4a decisions (from the lead's direction)

Keep the delegation proof and today's visibility semantics. Reuse the request's already-loaded polling records rather than rescanning:

1. `viewer/app/routes.js` `listThreads`: new option `onPollingThreads(rows)`, called once with the raw list that `hub.pollingThreads()` / `hub.allThreads()` returned (before `visible()` filtering, so every project-lead row is present). Existing callers are unchanged.
2. `viewer/app/project-delegation.js`: `publicForTarget(hub, targetId, { threads } = {})` and `cacheKeyForTarget(hub, targetId, options)`. When `threads` is given, use it instead of `hub.pollingThreads()`/`hub.allThreads()`. The loop is unchanged otherwise: rows that are not project leads, or whose polling facts do not list the target in `drivingIds`, are skipped in memory. Only candidate project-lead rows get the existing fresh `hub.threadSnapshot` re-read and identity checks.
3. `viewer/app/chat-cache.js`: `isDynamicProofCurrent(hub, id, thread, deps, noticeIndex, options = {})` passes `options.pollingThreads` through as `{ threads }` to `cacheKeyForTarget`. With no option, existing callers keep today's behaviour.
4. `viewer/app/project-lead-overview.js`: the overview captures the rows through `onPollingThreads` and passes them to each proof. If no rows were captured, it does not call the proof without them; history is `unavailable` with reason `not-loaded`. A changed delegation key still fails the proof, giving `stale`.
