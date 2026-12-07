# R2-D Report

## Changes by File

- `viewer/test/app-compaction.test.js`: Updated `fixture(call)` to wrap `hub.call` and throw `{ status: 404, message: 'not found' }` on `GET /v1/lead-input/:name` so legacy compaction tests receive a recognizable unsupported probe response while preserving existing call recording, behavior, and response timing.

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

Failing test in `viewer/test/app-compaction.test.js` (genuine production failure, not modified):
- `compaction conflict clears prior submit identity` (`viewer/test/app-compaction.test.js:142`): `f.target.queue[0].submit_id` is a generated UUID instead of `undefined`.
  - Production cause (`viewer/app/sessions.js:1186`, `1210`, `1268`): for a lead on a legacy machine (`GET /v1/lead-input/:name` returns 404), `deliver()` sets `next.submit_id ||= next._lead_input.id` at line 1186 before computing `const hadSubmitId = Boolean(next.submit_id) && ...` at line 1210. As a result, `hadSubmitId` is always `true`, and on `409 session is compacting` at line 1268 (`if (!hadSubmitId && !hadAmbiguous)`), `next.submit_id` is never cleared.
  - Reproduction: `node --test viewer/test/app-compaction.test.js`.

## What Could Not Be Done

- Did not fix the production bug in `viewer/app/sessions.js` (`compaction conflict clears prior submit identity`) because `viewer/app/sessions.js` is outside the ownership boundary and production code must not be modified.

## Choices

none
