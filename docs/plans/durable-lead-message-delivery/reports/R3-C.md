# R3-C — Positively recovered legacy delivery preserves rendered style

## Changes

- `viewer/app/sessions.js` (`deliver`, legacy payload style/render and reservation block):
  - When `next._lead_input?.protocol === 'legacy'` already exists without `text`:
    - If matching `next._managed_retry` evidence (`retryState?.text !== undefined`) exists for `target.name`, backfill `existingLegacyPin.text` and `style_version` from `_managed_retry` and persist before dispatch.
    - Otherwise (no rendered payload and no matching valid managed retry evidence), return `false` to keep waiting on positive lookup without posting unrendered `next.text` or inferring style.
  - Default `submitted` and `deliveredStyleVersion` to `savedPayload = existingLegacyPin ?? retryState`, rendering style from settings only when neither reservation applies.
  - When `pinLegacy` creates `next._lead_input` (`protocol: 'legacy'`), persist `text: submitted` and `...(deliveredStyleVersion !== undefined ? { style_version: deliveredStyleVersion } : {})` before saving and before the legacy POST.
  - Existing unpinned pre-upgrade entries (`!next._lead_input`) continue following their existing legacy behavior.
  - Confirmed `viewer/app/lead-recovery.js` (`markSubmittedSent` and `reconcileLegacySubmit`) already reads `entry._lead_input?.text ?? entry.text` and `entry._lead_input?.style_version`; left `lead-recovery.js` untouched.
  - Confirmed `viewer/app/sessions.js` (`publicQueueEntry`) already strips `_lead_input` from public queue and session projections.
- `viewer/test/app-durable-lead-delivery.test.js`:
  - Added `legacySubmitStates` and `GET /v1/sessions/:name/submit/:id` handling in `createIsolatedHarness` so real `Hub` restarts query the machine stub over HTTP.
  - Added two `R3-C` regression tests immediately before the `R2-B` test:
    1. Real Hub restart + lost acknowledgment + settings style change between original POST and positive original lookup, asserting one POST, one accepted/sent row, exact rendered sent text, preserved original queue ID and submit ID, matching `style_version` (`1`), and private `_lead_input` exclusion from `publicSession`.
    2. Legacy retry payload reuse across settings changes, `_managed_retry` backfill, and holding an unrecorded legacy pin (`protocol: 'legacy'` without `text` or `_managed_retry`) without posting, while preserving the reservation and not inferring style.

## Validation

### `node --test viewer/test/app-durable-lead-delivery.test.js`

```text
exit 0
ok 17 - T17 legacy_prompt_id seam: open/clear matching, ack reset, replay after newer open & restart, stale/untagged guards, and staged delivery_id retention
  ---
  duration_ms: 213.35204
  type: 'test'
  ...
# Subtest: pinned legacy fallback keeps submit_id on 404/unknown lookup without converting to safe retry
ok 18 - pinned legacy fallback keeps submit_id on 404/unknown lookup without converting to safe retry
  ---
  duration_ms: 81.887108
  type: 'test'
  ...
# Subtest: mixed-version admission guard: malformed/unversioned 200 and 404/501 with pending or enrolled retry never fall back to legacy
ok 19 - mixed-version admission guard: malformed/unversioned 200 and 404/501 with pending or enrolled retry never fall back to legacy
  ---
  duration_ms: 92.127033
  type: 'test'
  ...
# Subtest: R1-B: pending enrollment newer tracked legacy hold rejects older unidentified open & clear across Hub restart
ok 20 - R1-B: pending enrollment newer tracked legacy hold rejects older unidentified open & clear across Hub restart
  ---
  duration_ms: 174.336068
  type: 'test'
  ...
# Subtest: R3-C: pinned legacy fallback preserves rendered style across settings change, lost ack, and Hub restart
ok 21 - R3-C: pinned legacy fallback preserves rendered style across settings change, lost ack, and Hub restart
  ---
  duration_ms: 109.271778
  type: 'test'
  ...
# Subtest: R3-C: pinned legacy retry reuses saved payload, backfills _managed_retry, and never infers unrecorded legacy style
ok 22 - R3-C: pinned legacy retry reuses saved payload, backfills _managed_retry, and never infers unrecorded legacy style
  ---
  duration_ms: 111.387154
  type: 'test'
  ...
# Subtest: R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input
ok 23 - R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input
  ---
  duration_ms: 190.528446
  type: 'test'
  ...
1..23
# tests 23
# suites 0
# pass 23
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3636.409989
```

### `node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-restart-queue.test.js viewer/test/app-settings.test.js viewer/test/app-switch.test.js`

```text
exit 0
ok 130 - protected recovery preserves assistant and project lead scope
  ---
  duration_ms: 166.649937
  type: 'test'
  ...
# Subtest: ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
ok 131 - ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
  ---
  duration_ms: 72.989756
  type: 'test'
  ...
# Subtest: destination reassessment compares against recovered original effort when configured pin is blank
ok 132 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 149.93218
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 133 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 63.204604
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 134 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 64.152239
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 135 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 63.95922
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 136 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 193.925627
  type: 'test'
  ...
1..136
# tests 136
# suites 0
# pass 136
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 52530.428811
```

## Gaps / Unfinished

None.

## **Choices**

- `viewer/app/sessions.js` (`deliver`): Stored `text` and `style_version` on `next._lead_input` rather than a new top-level entry field so `publicQueueEntry` continues stripping private payload state and `leadRecovery.markSubmittedSent` reads it unchanged.
- `viewer/test/app-durable-lead-delivery.test.js` (`createIsolatedHarness`): Added `legacySubmitStates` and `GET /v1/sessions/:name/submit/:id` on the fake machine HTTP server instead of monkeypatching `hub.client.call` so `restartHub()` exercises the real restarted Hub HTTP lookup path.
