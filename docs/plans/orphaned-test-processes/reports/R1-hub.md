# R1-hub Report — App-Hub Restart Lifecycle & Thread Helper Diagnostics

## Changes by File

- [viewer/test/app-hub.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w6/viewer/test/app-hub.test.js#L26-L37): Added a local `createThread(context, input)` helper that asserts `PUT /settings/balancing` (`200`) and `POST /threads` (`201`, valid `id`, `sessions` array, and non-empty `sessions`) and fails with HTTP status and response details on error without logging session response bodies on success or retrying thread creation. Used `createThread` in `'stopped lead reports route to current lead while stopped sub-lead routes only researcher'` ([line 2542](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w6/viewer/test/app-hub.test.js#L2542)) and `'shownPins hides stale progress and keeps newer progress on merged threads'` ([line 2646](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w6/viewer/test/app-hub.test.js#L2646)).
- [viewer/test/app-hub.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w6/viewer/test/app-hub.test.js#L201-L207): Wrapped `restarted.init()` and the subsequent `restarted.thread(made.id)` assertion in `try { ... } finally { await restarted.close(); }` in `'keeps initialized hub state on disk across a new Hub instance'`, ensuring the second `Hub` instance and its 10 timers are closed even on intermediate failure.
- [viewer/test/helpers/app.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w6/viewer/test/helpers/app.js#L71-L81): Kept the shared `thread()` and `api()` helpers at their historical return semantics.

## Transient Error Investigation

- **Reproduction attempt:** Ran 30 bounded isolated fixture iterations (3 concurrent workers × 10 runs each) targeting `'stopped lead reports route to current lead while stopped sub-lead routes only researcher'` and `'shownPins hides stale progress and keeps newer progress on merged threads'`. All 30 runs exited 0; the transient failure from the standalone `app-hub.log` run did not reproduce.
- **Root-cause diagnostics:** The shared `thread()` helper returns `result.body` without checking HTTP status, which masks any non-201 `POST /threads` response behind downstream `TypeError` (`sessions[0]`) or `ENOENT` (`threads/undefined.json`) errors. The local `createThread()` helper in `viewer/test/app-hub.test.js` now fails at the request boundary with exact status and error details for those cases while preserving `helpers/app.js` semantics for all other callers.

## Validation

### 1. Hub lifecycle probe (`keeps initialized hub state on disk across a new Hub instance`)

```
✔ keeps initialized hub state on disk across a new Hub instance (347.714155ms)
HUB_PROBE {"unclosed":0,"timerCounts":[]}
ℹ tests 1
ℹ suites 0
ℹ pass 1
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 448.196376
HUB_PROBE {"unclosed":0,"timerCounts":[]}
```

### 2. `npm --prefix viewer test -- test/app-hub.test.js`

```
exit 0
# Subtest: applied trace enforces target provider consistency and required UUID/timestamp guards
ok 150 - applied trace enforces target provider consistency and required UUID/timestamp guards
  ---
  duration_ms: 285.653385
  type: 'test'
  ...
# Subtest: sign-in requests: (1) concurrent retry, (2) dismiss & restart, (5) unknown evidence, (6) supersede, (7) capacity disproval
ok 151 - sign-in requests: (1) concurrent retry, (2) dismiss & restart, (5) unknown evidence, (6) supersede, (7) capacity disproval
  ---
  duration_ms: 908.576221
  type: 'test'
  ...
# Subtest: sign-in requests: (4) confirmed sign-in before preflight refusal and version mismatch
ok 152 - sign-in requests: (4) confirmed sign-in before preflight refusal and version mismatch
  ---
  duration_ms: 446.393881
  type: 'test'
  ...
# Subtest: sign-in requests: (8) offline pause/removal/recurrence, (9) rename/collision refresh, (10) local label, (11) terminal/promotion
ok 153 - sign-in requests: (8) offline pause/removal/recurrence, (9) rename/collision refresh, (10) local label, (11) terminal/promotion
  ---
  duration_ms: 202.092745
  type: 'test'
  ...
# Subtest: sign-in requests: real balancer and fake machine status drive the request and card pair as evidence changes
ok 154 - sign-in requests: real balancer and fake machine status drive the request and card pair as evidence changes
  ---
  duration_ms: 650.957614
  type: 'test'
  ...
# Subtest: sign-in requests: fresh fallback selection clears the request before preflight refusal
ok 155 - sign-in requests: fresh fallback selection clears the request before preflight refusal
  ---
  duration_ms: 339.881589
  type: 'test'
  ...
# Subtest: sign-in requests: fallback closes a different explicit target without offering it until retry
ok 156 - sign-in requests: fallback closes a different explicit target without offering it until retry
  ---
  duration_ms: 456.906656
  type: 'test'
  ...
# Subtest: sign-in requests: suppressed fallback retains the same target and unknown evidence
ok 157 - sign-in requests: suppressed fallback retains the same target and unknown evidence
  ---
  duration_ms: 0.472636
  type: 'test'
  ...
# Subtest: sign-in requests: unavailable target clears despite unknown fallback, while unknown target remains
ok 158 - sign-in requests: unavailable target clears despite unknown fallback, while unknown target remains
  ---
  duration_ms: 796.991345
  type: 'test'
  ...
# (node:1319763) ExperimentalWarning: The MockTimers API is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: sign-in requests: capacity loss clears the target despite an unknown fallback and can recur
ok 159 - sign-in requests: capacity loss clears the target despite an unknown fallback and can recur
  ---
  duration_ms: 511.523656
  type: 'test'
  ...
# Subtest: usage event receipt time is captured before waiting for the thread lock
ok 160 - usage event receipt time is captured before waiting for the thread lock
  ---
  duration_ms: 7.077488
  type: 'test'
  ...
1..160
# tests 160
# suites 0
# pass 160
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 87608.097015
```

### 3. `npm --prefix viewer test -- test/{app-hub,app-new-stub,app-command-card,app-harnesses,app-project-tools-card,wc-tool,server}.test.js`

```
exit 0
ok 317 - run and check sanitize environment and report failures
  ---
  duration_ms: 477.514886
  type: 'test'
  ...
# Subtest: check deadline and SIGTERM kill stalled server and grandchild
ok 318 - check deadline and SIGTERM kill stalled server and grandchild
  ---
  duration_ms: 1466.654391
  type: 'test'
  ...
# Subtest: keyed lists report session status, unavailable sessions, failure and scratch checkout
ok 319 - keyed lists report session status, unavailable sessions, failure and scratch checkout
  ---
  duration_ms: 636.037851
  type: 'test'
  ...
# Subtest: keyed server lists report key status
ok 320 - keyed server lists report key status
  ---
  duration_ms: 609.051593
  type: 'test'
  ...
# Subtest: keyed check and run describe key handling while preserving caller environment
ok 321 - keyed check and run describe key handling while preserving caller environment
  ---
  duration_ms: 480.699401
  type: 'test'
  ...
# Subtest: check handshakes unkeyed and keyed HTTP servers and list reports transport
ok 322 - check handshakes unkeyed and keyed HTTP servers and list reports transport
  ---
  duration_ms: 253.612487
  type: 'test'
  ...
# Subtest: check reports HTTP server failures with the keyed note only for keyed tools
ok 323 - check reports HTTP server failures with the keyed note only for keyed tools
  ---
  duration_ms: 166.421798
  type: 'test'
  ...
# Subtest: check deadline on a stalled HTTP server reports a timeout and closes its session
ok 324 - check deadline on a stalled HTTP server reports a timeout and closes its session
  ---
  duration_ms: 1963.408762
  type: 'test'
  ...
# Subtest: check skips the live handshake only for Windows HTTP servers on WSL
ok 325 - check skips the live handshake only for Windows HTTP servers on WSL
  ---
  duration_ms: 235.094635
  type: 'test'
  ...
# Subtest: bridge reports keys added after the tool was offered
ok 326 - bridge reports keys added after the tool was offered
  ---
  duration_ms: 54.465168
  type: 'test'
  ...
# Subtest: machine keyed runs handle results, transport failures, and local fallback
ok 327 - machine keyed runs handle results, transport failures, and local fallback
  ---
  duration_ms: 595.12816
  type: 'test'
  ...
# Subtest: machine run reports refusal after successful discovery
ok 328 - machine run reports refusal after successful discovery
  ---
  duration_ms: 71.873083
  type: 'test'
  ...
1..328
# tests 328
# suites 0
# pass 328
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 95636.956046
```

## Choices

- `viewer/test/app-hub.test.js`: Added a local `createThread` helper scoped to `app-hub.test.js` (used in the two named cases) rather than altering the shared `thread()` helper in `viewer/test/helpers/app.js`, preserving historical return semantics for stub and delayed-session callers across both viewer suites.
