# R1-C Report: Durable Legacy Permission Clear Replay

## Changes by File

- `machine/service.js`:
  - In `drainSpoolNow`, kept `trackedClear` (`prompt-cleared` with `legacy_prompt_id`) in `spool/events` and `lead_input.legacy_clears` on HTTP 4xx refusals (including 422) instead of removing it, setting `legacy_clear_rejected`, or moving the file to `spool/rejected/events`, while continuing the drain loop so other spool events still proceed and existing `spoolTimer` / startup drains replay the identical envelope.
  - Removed the `legacy_clear_rejected` guard from `settleUntrackedPromptClear` and `drainSpoolNow` acknowledgment cleanup since tracked clears are only retired by a matching durable `applied` or `superseded` response.
- `machine/lib/lead-input.js`:
  - Removed the `legacy_clear_rejected` field checks from `markLegacyClearAcknowledged` and `enrollLeadInput`; pending tracked clears continue to fence enrollment via `li.legacy_clears?.length` and `li.legacy_clear_ack_required`.
- `machine/test/lead-delivery-integration.test.js`:
  - Replaced the permanent-rejection fixture with `422 refused tracked legacy clear stays durably replayable across restart until identical envelope is applied, and pre-upgrade untracked clear stays compatible`, verifying 422 keeps the clear in `spool/events` and `legacy_clears`, other spool events still proceed, enrollment stays 409 across a real service restart with no physical key/paste calls, later positive application of the identical envelope retires the clear and unlocks enrollment, and pre-upgrade untracked clears remain compatible.

## Validation

```text
$ node --test machine/test/lead-input.test.js machine/test/lead-delivery-integration.test.js machine/test/source-bridge.test.js machine/test/service.test.js
exit 0
  duration_ms: 168.62943
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-6f92eca83105.slice
# machine service listening on 127.0.0.1:46397
# machine: screen startup cleanup failed: wcscreen-8d4490dd7b25.slice
# machine service listening on 127.0.0.1:43927
# Subtest: interrupt fallback recognizes a queued successor and holds an ambiguous genuine hook
ok 197 - interrupt fallback recognizes a queued successor and holds an ambiguous genuine hook
  ---
  duration_ms: 139.389157
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-388d8f0b0a11.slice
# machine service listening on 127.0.0.1:36599
# Subtest: Antigravity idle reconciliation admits the staged failure before inferring completion
ok 198 - Antigravity idle reconciliation admits the staged failure before inferring completion
  ---
  duration_ms: 362.394948
  type: 'test'
  ...
1..198
# tests 198
# suites 0
# pass 198
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 56967.902826
```

## Unresolved / Not Done

None.

## Choices

- `machine/service.js` and `machine/lib/lead-input.js`: Removed `legacy_clear_rejected` rather than leaving a dead branch, because tracked clears now remain in `legacy_clears` across all 4xx refusals until a matching `applied` or `superseded` response retires them.
