# R3-C — Positively recovered legacy delivery preserves rendered style

## Changes

- `viewer/app/sessions.js` (`deliver`, legacy payload style/render and reservation block):
  - When `next._lead_input?.protocol === 'legacy'` already exists:
    - If `text` is recorded on `next._lead_input`, reuse `next._lead_input.text` and `next._lead_input.style_version` directly without reloading settings or re-rendering style.
    - If `text` is absent on `next._lead_input` and matching `next._managed_retry` evidence exists for `target.name`, backfill `next._lead_input.text` and `style_version` from `_managed_retry` and persist before dispatch.
    - If `text` is absent and no `_managed_retry` evidence exists, keep `next.text` and `style_version = undefined` without retroactively inferring current style.
  - When `pinLegacy` creates `next._lead_input` (`protocol: 'legacy'`), persist `text: submitted` and `...(deliveredStyleVersion !== undefined ? { style_version: deliveredStyleVersion } : {})` before saving and before the legacy POST.
  - Confirmed `viewer/app/lead-recovery.js` (`markSubmittedSent` and `reconcileLegacySubmit`) already reads `entry._lead_input?.text ?? entry.text` and `entry._lead_input?.style_version`; left `lead-recovery.js` untouched.
  - Confirmed `viewer/app/sessions.js` (`publicQueueEntry`) already strips `_lead_input` from public queue and session projections.
- `viewer/test/app-durable-lead-delivery.test.js`:
  - Added `legacySubmitStates` and `GET /v1/sessions/:name/submit/:id` handling in `createIsolatedHarness` so real `Hub` restarts query the machine stub over HTTP.
  - Added two `R3-C` regression tests immediately before the `R2-B` test:
    1. Real Hub restart + lost acknowledgment + settings style change between original POST and positive original lookup, asserting one POST, one accepted/sent row, exact rendered sent text, preserved original queue ID and submit ID, matching `style_version` (`1`), and private `_lead_input` exclusion from `publicSession`.
    2. Legacy retry payload reuse across settings changes, `_managed_retry` backfill, and no retroactive style inference when an unrecorded legacy pin lacks `_managed_retry`.

## Validation

### `node --test viewer/test/app-durable-lead-delivery.test.js`

```text
exit 0
ok 12 - defect 1 & 2: Send now buffered draft retries as {retry:true, intent:ordinary}; multi-turn active_turns and Live Restart settlement
  ---
  duration_ms: 217.124073
  type: 'test'
  ...
# Subtest: defect 3: no fixed-count eviction of >50 deferred completions or >600 transcript coordinates; table dedup keeps fields & strips trailers
ok 13 - defect 3: no fixed-count eviction of >50 deferred completions or >600 transcript coordinates; table dedup keeps fields & strips trailers
  ---
  duration_ms: 210.095739
  type: 'test'
  ...
# Subtest: defect 4: older source failure does not overwrite newer account limit or clear newer holds after reset
ok 14 - defect 4: older source failure does not overwrite newer account limit or clear newer holds after reset
  ---
  duration_ms: 114.833143
  type: 'test'
  ...
# Subtest: defect 5: guarded prompt/enrollment boundary: tagged open/clear, early clear, epoch supersede, legacy reject after commit
ok 15 - defect 5: guarded prompt/enrollment boundary: tagged open/clear, early clear, epoch supersede, legacy reject after commit
  ---
  duration_ms: 179.410651
  type: 'test'
  ...
# Subtest: defect 2: replacement restart_context enrolls under /v1/lead-input, completes before next input, and manual restartLead preserves unresolved predecessor receipt
ok 16 - defect 2: replacement restart_context enrolls under /v1/lead-input, completes before next input, and manual restartLead preserves unresolved predecessor receipt
  ---
  duration_ms: 616.758974
  type: 'test'
  ...
# Subtest: T17 legacy_prompt_id seam: open/clear matching, ack reset, replay after newer open & restart, stale/untagged guards, and staged delivery_id retention
ok 17 - T17 legacy_prompt_id seam: open/clear matching, ack reset, replay after newer open & restart, stale/untagged guards, and staged delivery_id retention
  ---
  duration_ms: 317.654665
  type: 'test'
  ...
# Subtest: pinned legacy fallback keeps submit_id on 404/unknown lookup without converting to safe retry
ok 18 - pinned legacy fallback keeps submit_id on 404/unknown lookup without converting to safe retry
  ---
  duration_ms: 153.664858
  type: 'test'
  ...
# Subtest: mixed-version admission guard: malformed/unversioned 200 and 404/501 with pending or enrolled retry never fall back to legacy
ok 19 - mixed-version admission guard: malformed/unversioned 200 and 404/501 with pending or enrolled retry never fall back to legacy
  ---
  duration_ms: 141.211988
  type: 'test'
  ...
# Subtest: R1-B: pending enrollment newer tracked legacy hold rejects older unidentified open & clear across Hub restart
ok 20 - R1-B: pending enrollment newer tracked legacy hold rejects older unidentified open & clear across Hub restart
  ---
  duration_ms: 306.260336
  type: 'test'
  ...
# Subtest: R3-C: pinned legacy fallback preserves rendered style across settings change, lost ack, and Hub restart
ok 21 - R3-C: pinned legacy fallback preserves rendered style across settings change, lost ack, and Hub restart
  ---
  duration_ms: 147.43694
  type: 'test'
  ...
# Subtest: R3-C: pinned legacy retry reuses saved payload, backfills _managed_retry, and never infers unrecorded legacy style
ok 22 - R3-C: pinned legacy retry reuses saved payload, backfills _managed_retry, and never infers unrecorded legacy style
  ---
  duration_ms: 117.344079
  type: 'test'
  ...
# Subtest: R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input
ok 23 - R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input
  ---
  duration_ms: 264.731654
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
# duration_ms 5772.215831
```

### `node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-hub.test.js viewer/test/app-lead-messages.test.js viewer/test/app-lead-receipt-limits.test.js viewer/test/app-restart-queue.test.js viewer/test/app-settings.test.js viewer/test/app-switch.test.js`

```text
exit 0
ok 285 - delayed downgrade completion holds queue without interrupting newer accepted Send Now turn or busy 409
  ---
  duration_ms: 122.813414
  type: 'test'
  ...
# Subtest: restart after ambiguous switch response queries GET /switch/:id without starting a new switch
ok 286 - restart after ambiguous switch response queries GET /switch/:id without starting a new switch
  ---
  duration_ms: 104.245634
  type: 'test'
  ...
# Subtest: late evidence after completed switch with unconfirmed effort reassesses destination without capping it
ok 287 - late evidence after completed switch with unconfirmed effort reassesses destination without capping it
  ---
  duration_ms: 111.369751
  type: 'test'
  ...
# Subtest: lost submit response persists submit_id and reconciles accepted message before releasing recovery
ok 288 - lost submit response persists submit_id and reconciles accepted message before releasing recovery
  ---
  duration_ms: 102.881036
  type: 'test'
  ...
# Subtest: failure after earlier switch restores request source, updates one needs card, and resolves on recovery
ok 289 - failure after earlier switch restores request source, updates one needs card, and resolves on recovery
  ---
  duration_ms: 114.81009
  type: 'test'
  ...
# Subtest: protected recovery preserves assistant and project lead scope
ok 290 - protected recovery preserves assistant and project lead scope
  ---
  duration_ms: 119.33448
  type: 'test'
  ...
# Subtest: ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
ok 291 - ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
  ---
  duration_ms: 105.219342
  type: 'test'
  ...
# Subtest: destination reassessment compares against recovered original effort when configured pin is blank
ok 292 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 153.88458
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 293 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 102.829927
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 294 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 73.093291
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 295 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 76.318559
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 296 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 203.437672
  type: 'test'
  ...
1..296
# tests 296
# suites 0
# pass 296
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 227834.57987
```

## Gaps / Unfinished

None.

## **Choices**

- `viewer/app/sessions.js` (`deliver`): Stored `text` and `style_version` on `next._lead_input` rather than a new top-level entry field so `publicQueueEntry` continues stripping private payload state and `leadRecovery.markSubmittedSent` reads it unchanged.
- `viewer/test/app-durable-lead-delivery.test.js` (`createIsolatedHarness`): Added `legacySubmitStates` and `GET /v1/sessions/:name/submit/:id` on the fake machine HTTP server instead of monkeypatching `hub.client.call` so `restartHub()` exercises the real restarted Hub HTTP lookup path.
