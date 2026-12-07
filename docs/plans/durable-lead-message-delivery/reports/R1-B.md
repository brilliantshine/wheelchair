# R1-B: Older unidentified legacy permission open

## Changes
- `viewer/app/lead-input.js`: In `applyPromptEvent`, added an `else if (target._legacy_prompt_guard?.legacy_prompt_id)` branch for unidentified untagged legacy `prompt` open events (`!legacyPromptId`) so they call `recordSupersededPromptDeliveryId(target, payload.delivery_id)` and return `{ handled: true, applied: false, superseded: true }` without retiring or replacing the active identified hold, closing its Needs card, or deleting `_legacy_prompt_guard`. Pre-upgrade untracked behavior when `_legacy_prompt_guard` is absent and tracked legacy replay behavior remain unchanged.
- `viewer/test/app-durable-lead-delivery.test.js`: Added test `R1-B: pending enrollment newer tracked legacy hold rejects older unidentified open & clear across Hub restart` verifying pre-upgrade untracked open/clear when no identified hold exists, rejection of unidentified open (`superseded: true`) and unidentified clear (`ignored: true`) while a newer tracked legacy prompt holds `_legacy_prompt_guard` under pending enrollment, persistence and replay across `h.restartHub()`, and successful matching clear afterwards.

## Validation
```text
$ node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-durable-delivery-admission.test.js
exit 0
ok 19 - Pi/OpenRouter exclusion and T6 guard helpers (Archive, Handoff, browser keys, consultation)
  ---
  duration_ms: 27.352326
  type: 'test'
  ...
# Subtest: Send now deferral retains priority ahead of limit-expiry Continue and behind restart_context; deferred completion replays after receipt settles
ok 20 - Send now deferral retains priority ahead of limit-expiry Continue and behind restart_context; deferred completion replays after receipt settles
  ---
  duration_ms: 30.904193
  type: 'test'
  ...
# Subtest: defect 1: unknown session 404 does not mark unsupported; identity disagreement never overwrites; finalized unsent permanent fence requeues
ok 21 - defect 1: unknown session 404 does not mark unsupported; identity disagreement never overwrites; finalized unsent permanent fence requeues
  ---
  duration_ms: 26.788917
  type: 'test'
  ...
# Subtest: defect 1 & 2: Send now buffered draft retries as {retry:true, intent:ordinary}; multi-turn active_turns and Live Restart settlement
ok 22 - defect 1 & 2: Send now buffered draft retries as {retry:true, intent:ordinary}; multi-turn active_turns and Live Restart settlement
  ---
  duration_ms: 37.751818
  type: 'test'
  ...
# Subtest: defect 3: no fixed-count eviction of >50 deferred completions or >600 transcript coordinates; table dedup keeps fields & strips trailers
ok 23 - defect 3: no fixed-count eviction of >50 deferred completions or >600 transcript coordinates; table dedup keeps fields & strips trailers
  ---
  duration_ms: 49.590253
  type: 'test'
  ...
# Subtest: defect 4: older source failure does not overwrite newer account limit or clear newer holds after reset
ok 24 - defect 4: older source failure does not overwrite newer account limit or clear newer holds after reset
  ---
  duration_ms: 28.899938
  type: 'test'
  ...
# Subtest: defect 5: guarded prompt/enrollment boundary: tagged open/clear, early clear, epoch supersede, legacy reject after commit
ok 25 - defect 5: guarded prompt/enrollment boundary: tagged open/clear, early clear, epoch supersede, legacy reject after commit
  ---
  duration_ms: 38.227979
  type: 'test'
  ...
# Subtest: defect 2: replacement restart_context enrolls under /v1/lead-input, completes before next input, and manual restartLead preserves unresolved predecessor receipt
ok 26 - defect 2: replacement restart_context enrolls under /v1/lead-input, completes before next input, and manual restartLead preserves unresolved predecessor receipt
  ---
  duration_ms: 177.53549
  type: 'test'
  ...
# Subtest: T17 legacy_prompt_id seam: open/clear matching, ack reset, replay after newer open & restart, stale/untagged guards, and staged delivery_id retention
ok 27 - T17 legacy_prompt_id seam: open/clear matching, ack reset, replay after newer open & restart, stale/untagged guards, and staged delivery_id retention
  ---
  duration_ms: 54.394377
  type: 'test'
  ...
# Subtest: pinned legacy fallback keeps submit_id on 404/unknown lookup without converting to safe retry
ok 28 - pinned legacy fallback keeps submit_id on 404/unknown lookup without converting to safe retry
  ---
  duration_ms: 30.331778
  type: 'test'
  ...
# Subtest: mixed-version admission guard: malformed/unversioned 200 and 404/501 with pending or enrolled retry never fall back to legacy
ok 29 - mixed-version admission guard: malformed/unversioned 200 and 404/501 with pending or enrolled retry never fall back to legacy
  ---
  duration_ms: 32.125891
  type: 'test'
  ...
# Subtest: R1-B: pending enrollment newer tracked legacy hold rejects older unidentified open & clear across Hub restart
ok 30 - R1-B: pending enrollment newer tracked legacy hold rejects older unidentified open & clear across Hub restart
  ---
  duration_ms: 52.972687
  type: 'test'
  ...
1..30
# tests 30
# suites 0
# pass 30
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1190.389581
```

## Not done
None.

## Choices
- `viewer/app/lead-input.js` (`applyPromptEvent`): Rejected unidentified untagged legacy `prompt` opens while `target._legacy_prompt_guard?.legacy_prompt_id` is active as `superseded: true` with `recordSupersededPromptDeliveryId` rather than `ignored: true`, so late replay of the same `delivery_id` stays deduplicated even after the newer hold is later cleared.
