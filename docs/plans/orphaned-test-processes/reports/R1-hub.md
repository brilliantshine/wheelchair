# R1-hub Report — App-Hub Restart Lifecycle & Thread Helper Diagnostics

## Changes by File

- [viewer/test/app-hub.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w6/viewer/test/app-hub.test.js#L188-L194): Wrapped `restarted.init()` and the subsequent `restarted.thread(made.id)` assertion in `try { ... } finally { await restarted.close(); }` in `'keeps initialized hub state on disk across a new Hub instance'`, ensuring the second `Hub` instance and its 10 timers are closed even on intermediate failure.
- [viewer/test/helpers/app.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w6/viewer/test/helpers/app.js#L71-L95):
  - Updated `api()` to catch non-JSON responses and throw `${method} ${route} returned non-JSON (${response.status}): ...` with up to 500 characters of response text.
  - Updated `thread()` to assert `PUT /settings/balancing` returns `200` and `POST /threads` returns `201` with a valid `id`, `sessions` array, and (for non-stub threads) at least one session, throwing an error with HTTP status and JSON body on failure instead of returning an error body that later fails on `sessions[0]` or `threads/undefined.json`.

## Transient Error Investigation

- **Reproduction attempt:** Ran 30 bounded isolated fixture iterations (3 concurrent workers x 10 runs each) targeting `'stopped lead reports route to current lead while stopped sub-lead routes only researcher'` and `'shownPins hides stale progress and keeps newer progress on merged threads'`. All 30 runs exited 0; the transient failure from the standalone `app-hub.log` run did not reproduce.
- **Root-cause diagnostics:** In `viewer/test/helpers/app.js`, `thread()` previously ignored the HTTP status of `PUT /settings/balancing` and `POST /threads` and returned `result.body` unchecked, masking any non-201 response behind downstream `TypeError` (`sessions[0]`) or `ENOENT` (`threads/undefined.json`) errors. `thread()` and `api()` now fail at the request boundary with exact status and response details.

## Validation

### 1. Hub lifecycle probe (`keeps initialized hub state on disk across a new Hub instance`)

```
✔ keeps initialized hub state on disk across a new Hub instance (323.201036ms)
HUB_PROBE {"unclosed":0,"timerCounts":[]}
ℹ tests 1
ℹ suites 0
ℹ pass 1
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 410.180609
HUB_PROBE {"unclosed":0,"timerCounts":[]}
```

### 2. `npm --prefix viewer test -- test/app-hub.test.js`

```
exit 0
# Subtest: sign-in requests: (1) concurrent retry, (2) dismiss & restart, (5) unknown evidence, (6) supersede, (7) capacity disproval
ok 151 - sign-in requests: (1) concurrent retry, (2) dismiss & restart, (5) unknown evidence, (6) supersede, (7) capacity disproval
  ---
  duration_ms: 984.269337
  type: 'test'
  ...
# Subtest: sign-in requests: (4) confirmed sign-in before preflight refusal and version mismatch
ok 152 - sign-in requests: (4) confirmed sign-in before preflight refusal and version mismatch
  ---
  duration_ms: 526.525101
  type: 'test'
  ...
# Subtest: sign-in requests: (8) offline pause/removal/recurrence, (9) rename/collision refresh, (10) local label, (11) terminal/promotion
ok 153 - sign-in requests: (8) offline pause/removal/recurrence, (9) rename/collision refresh, (10) local label, (11) terminal/promotion
  ---
  duration_ms: 214.673242
  type: 'test'
  ...
# Subtest: sign-in requests: real balancer and fake machine status drive the request and card pair as evidence changes
ok 154 - sign-in requests: real balancer and fake machine status drive the request and card pair as evidence changes
  ---
  duration_ms: 710.750229
  type: 'test'
  ...
# Subtest: sign-in requests: fresh fallback selection clears the request before preflight refusal
ok 155 - sign-in requests: fresh fallback selection clears the request before preflight refusal
  ---
  duration_ms: 409.568346
  type: 'test'
  ...
# Subtest: sign-in requests: fallback closes a different explicit target without offering it until retry
ok 156 - sign-in requests: fallback closes a different explicit target without offering it until retry
  ---
  duration_ms: 482.484347
  type: 'test'
  ...
# Subtest: sign-in requests: suppressed fallback retains the same target and unknown evidence
ok 157 - sign-in requests: suppressed fallback retains the same target and unknown evidence
  ---
  duration_ms: 0.353147
  type: 'test'
  ...
# Subtest: sign-in requests: unavailable target clears despite unknown fallback, while unknown target remains
ok 158 - sign-in requests: unavailable target clears despite unknown fallback, while unknown target remains
  ---
  duration_ms: 887.541967
  type: 'test'
  ...
# (node:1259408) ExperimentalWarning: The MockTimers API is an experimental feature and might change at any time
# (Use `node --trace-warnings ...` to show where the warning was created)
# Subtest: sign-in requests: capacity loss clears the target despite an unknown fallback and can recur
ok 159 - sign-in requests: capacity loss clears the target despite an unknown fallback and can recur
  ---
  duration_ms: 485.399245
  type: 'test'
  ...
# Subtest: usage event receipt time is captured before waiting for the thread lock
ok 160 - usage event receipt time is captured before waiting for the thread lock
  ---
  duration_ms: 6.555137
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
# duration_ms 85085.504027
```

### 3. `npm --prefix viewer test -- test/{app-hub,app-new-stub,app-command-card,app-harnesses,app-project-tools-card,wc-tool,server}.test.js`

```
exit 0
ok 317 - run and check sanitize environment and report failures
  ---
  duration_ms: 478.004309
  type: 'test'
  ...
# Subtest: check deadline and SIGTERM kill stalled server and grandchild
ok 318 - check deadline and SIGTERM kill stalled server and grandchild
  ---
  duration_ms: 1453.046819
  type: 'test'
  ...
# Subtest: keyed lists report session status, unavailable sessions, failure and scratch checkout
ok 319 - keyed lists report session status, unavailable sessions, failure and scratch checkout
  ---
  duration_ms: 621.307724
  type: 'test'
  ...
# Subtest: keyed server lists report key status
ok 320 - keyed server lists report key status
  ---
  duration_ms: 659.642428
  type: 'test'
  ...
# Subtest: keyed check and run describe key handling while preserving caller environment
ok 321 - keyed check and run describe key handling while preserving caller environment
  ---
  duration_ms: 503.814161
  type: 'test'
  ...
# Subtest: check handshakes unkeyed and keyed HTTP servers and list reports transport
ok 322 - check handshakes unkeyed and keyed HTTP servers and list reports transport
  ---
  duration_ms: 278.093299
  type: 'test'
  ...
# Subtest: check reports HTTP server failures with the keyed note only for keyed tools
ok 323 - check reports HTTP server failures with the keyed note only for keyed tools
  ---
  duration_ms: 177.521326
  type: 'test'
  ...
# Subtest: check deadline on a stalled HTTP server reports a timeout and closes its session
ok 324 - check deadline on a stalled HTTP server reports a timeout and closes its session
  ---
  duration_ms: 1970.572126
  type: 'test'
  ...
# Subtest: check skips the live handshake only for Windows HTTP servers on WSL
ok 325 - check skips the live handshake only for Windows HTTP servers on WSL
  ---
  duration_ms: 235.968279
  type: 'test'
  ...
# Subtest: bridge reports keys added after the tool was offered
ok 326 - bridge reports keys added after the tool was offered
  ---
  duration_ms: 60.006201
  type: 'test'
  ...
# Subtest: machine keyed runs handle results, transport failures, and local fallback
ok 327 - machine keyed runs handle results, transport failures, and local fallback
  ---
  duration_ms: 571.002322
  type: 'test'
  ...
# Subtest: machine run reports refusal after successful discovery
ok 328 - machine run reports refusal after successful discovery
  ---
  duration_ms: 68.436524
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
# duration_ms 89520.536565
```

## Choices

- `viewer/test/helpers/app.js`: Enforced non-empty `sessions` in `thread()` only when `!input.stub` so existing stub-creation callers (`{ stub: true }`) continue to work.
- `viewer/test/helpers/app.js`: Added a non-JSON parse guard in `api()` so non-JSON HTTP error bodies include the HTTP status and route instead of a bare `SyntaxError`.
