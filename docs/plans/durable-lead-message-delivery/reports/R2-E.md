# R2-E Report

## Changes by File

- `viewer/test/app-switch.test.js`:
  - Updated `fixture()` and `gptProtectedFixture()` `hub.call` doubles to throw `{ status: 404, message: 'not found' }` on `GET /v1/lead-input/:name` instead of returning a catch-all success object, preserving other behavior and response timing.
  - Updated `delayed downgrade completion holds queue without interrupting newer accepted Send Now turn or busy 409` to use an enrolled `/v1/lead-input/agent` machine double (and `receipt_turn_id` on the delayed older turn and newer aborted turn completions) because the point of that test is an accepted mid-turn Send Now turn.

## Validation

Command:
```bash
node --test viewer/test/app-compaction.test.js viewer/test/app-switch.test.js
```

Output:
```text
exit 1
  duration_ms: 45.049364
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 40 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 46.029769
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 41 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 40.93652
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 42 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 133.101872
  type: 'test'
  ...
1..42
# tests 42
# suites 0
# pass 40
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6714.180715
```

Failing test in `viewer/test/app-switch.test.js` (genuine production failure owned by R2-B, not modified):
- `lost submit response persists submit_id and reconciles accepted message before releasing recovery` (`viewer/test/app-switch.test.js:719`): `thread.sent.filter((s) => s.submit_id === lostId).length` is `0` instead of `1`.
  - Production cause (`viewer/app/lead-recovery.js:420`): switch recovery skips the original legacy submission lookup (`GET /v1/sessions/agent/submit/:id`) and sends continuation without recording the accepted legacy input in `thread.sent`.
  - Reproduction: `node --test viewer/test/app-switch.test.js`.

## What Could Not Be Done

- Did not fix the production bug in `viewer/app/lead-recovery.js` (`lost submit response persists submit_id and reconciles accepted message before releasing recovery`), which is owned by R2-B.

## Choices

- `viewer/test/app-switch.test.js`: Used an enrolled `/v1/lead-input/agent` machine double with `receipt_turn_id` on turn-ended events in `delayed downgrade completion holds queue without interrupting newer accepted Send Now turn or busy 409` because the test specifically exercises an accepted mid-turn Send Now turn.
