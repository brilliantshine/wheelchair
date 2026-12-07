# R6-A Report — Exact enrolled stop admission in `machine/service.js`

## Changes by file

- `machine/service.js`:
  - In `stop(name)` under `this.withSessionLock(name, ...)`, checked `const enrolled = isSessionEnrolled(pre)`.
  - For enrolled sessions (including when `pre.end_reason` is set), issued `this.tmux(['kill-session', '-t', `=${name}`])` and checked `const live = this.liveTmux()`. When `!live || live.has(name)`, returned `{ pending: true, state: !live ? 'unknown' : 'running', ...(pre.end_reason ? { end_reason: pre.end_reason } : {}) }` immediately (causing `DELETE /v1/sessions/:name` to return HTTP 202), before `turnPoller`, `prepareOfflineHooksForSession`, `reconcileSessionOnStop`, `revisitPendingCandidates`, `finalizeOnStop`, `clearSubmitState`, `abortToolRuns`, `stopFatal`, or any stopped status/cleanup.
  - When positive exact tmux absence is confirmed (`live && !live.has(name)`), continued through `turnPoller` / `prepareOfflineHooksForSession` / `reconcileSessionOnStop` / `revisitPendingCandidates` (preserving matching completion from staged replay) and passed `stopConfirmed: true` explicitly to `leadInput.finalizeOnStop(this, session, { adapter, stopConfirmed: true })`.
  - Left non-enrolled legacy/fatal paths (`else if (!pre.end_reason) this.tmux(['kill-session', '-t', name])`) unchanged.
  - In `reconcileLostLeadPanes()`, tightened both the outer (`live.has(candidate.name)`) and fresh-under-lock (`!freshLive || freshLive.has(cur.name) || (cur.status !== 'ready' && cur.status !== 'stopped')`) liveness checks across all candidate statuses so a persisted `stopped` label with a still-live pane cannot reach `finalizeOnStop`, and passed `stopConfirmed: true` on confirmed absence. (All `finalizeConfirmedStop` callers in `reconcileLostLeadPanes` and `restartSession` already sit behind `live && !live.has(name)`.)
- `machine/test/lead-input.test.js`:
  - Updated `setupService` `kill-session` mock to remove the killed target from `liveSet` on success.
  - Added targeted test `enrolled stop admission: failed/unknown kill and live fatal pane stay 202 pending without cleanup; confirmed stop preserves staged replay`, including `reconcileLostLeadPanes()` with `status: 'stopped'` and a live pane (both outer and fresh liveness checks).
- `machine/test/lead-delivery-integration.test.js`:
  - Updated `setupService` `kill-session` mock to remove the killed target from `liveSet` on success.

## Validation

### 1. Sub-lead `failed-enrolled-stop.cjs` reproduction
```text
$ node /tmp/wc-1000/861e17b4533d/wheelchair-durable-build.vI9nbR/failed-enrolled-stop.cjs
failed-enrolled-stop exit 0
{"killAttempts":1,"originalPaneRunning":true,"status":"ready","durableTurnState":"active","activeTurnId":"turn-original"}
```

### 2. `machine/test/lead-input.test.js` + `machine/test/lead-delivery-integration.test.js` (17/17 pass)
```text
$ bash machine/test/run.sh machine/test/lead-input.test.js machine/test/lead-delivery-integration.test.js
lead-tests exit 0
# Subtest: enrolled stop admission: failed/unknown kill and live fatal pane stay 202 pending without cleanup; confirmed stop preserves staged replay
ok 17 - enrolled stop admission: failed/unknown kill and live fatal pane stay 202 pending without cleanup; confirmed stop preserves staged replay
  ---
  duration_ms: 114.330461
  type: 'test'
  ...
1..17
# tests 17
# suites 0
# pass 17
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4438.081886
```

### 3. `machine/test/service.test.js` (172/172 pass)
```text
$ bash machine/test/run.sh machine/test/service.test.js
service-test exit 0
1..172
# tests 172
# suites 0
# pass 172
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 53338.892189
```

### 4. `machine/test/kimi.test.js` + `machine/test/remediation-r5.test.js` + `machine/test/lead-terminal.test.js` (62/62 pass)
```text
$ bash machine/test/run.sh machine/test/kimi.test.js machine/test/remediation-r5.test.js machine/test/lead-terminal.test.js
other-tests exit 0
1..62
# tests 62
# suites 0
# pass 62
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3790.977465
```

### 5. `machine/test/switch-http.test.js` + `machine/test/char-service-branches.test.js` (26/26 pass)
```text
$ bash machine/test/run.sh machine/test/switch-http.test.js machine/test/char-service-branches.test.js
switch-tests exit 0
1..26
# tests 26
# suites 0
# pass 26
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5729.330059
```

### 6. `machine/test/session-compaction.test.js` + `machine/test/pane-target.test.js` (13/13 pass)
```text
$ bash machine/test/run.sh machine/test/session-compaction.test.js machine/test/pane-target.test.js
pane-tests exit 0
1..13
# tests 13
# suites 0
# pass 13
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2376.616505
```

## Could not do
none

## **Choices**
- `machine/service.js` (`stop`): gated exact-target `kill-session -t =${name}` and `liveTmux()` admission on `isSessionEnrolled(pre)` (including when `pre.end_reason` is set) before `turnPoller`, `prepareOfflineHooksForSession`, `reconcileSessionOnStop`, `revisitPendingCandidates`, `finalizeOnStop`, `clearSubmitState`, `abortToolRuns`, and `stopFatal`, leaving non-enrolled legacy/fatal paths untouched.
- `machine/service.js` (`stop`): returned `{ pending: true, state: !live ? 'unknown' : 'running', ...(pre.end_reason ? { end_reason: pre.end_reason } : {}) }` when `!live || live.has(name)`, reusing the `liveRestart`/`stopFatal` pending/state fields and driving the existing `result?.pending ? 202 : 200` route response.
- `machine/test/lead-input.test.js` & `machine/test/lead-delivery-integration.test.js`: updated both `setupService` `kill-session` mocks to delete the killed target from `liveSet` on success so existing stop tests reflect real tmux absence when `kill-session` succeeds.
