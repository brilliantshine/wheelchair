# R7-C: Hub legacy prompt duplicate acknowledgment

## Summary

Fixed Hub duplicate prompt acknowledgment in `viewer/app/sessions.js` and `viewer/app/lead-input.js` so that an already receipt-capable machine replaying a `prompt-cleared` / `permission-cleared` event whose `delivery_id` was durably persisted only in `thread.delivered_ids` by an older Hub (`43ff7dd6a0daf6193ac13072a083ce24caee880d`) recovers safely when positive closure evidence exists, or records `superseded: true` under a provably newer scoped hold.

## Changes by file

- [`viewer/app/lead-input.js`](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w45/viewer/app/lead-input.js):
  - Added `hasPositiveClosedLegacyPromptState(thread, target)`, `hasProvablyNewerScopedLegacyHold(target, legacyPromptId, payload)`, and `resolveDuplicatePromptEvent(thread, target, payload)`.
  - Preserves existing `_applied_prompt_delivery_ids`, `_superseded_prompt_delivery_ids`, and `_retired_legacy_prompt_ids` registry guards and response shapes (`{ ok: true, duplicate: true, applied, ...(superseded ? { superseded: true } : {}) }`).
  - Requires matching `pane_generation` when both `payload.pane_generation` and `target.pane_generation` are integers.
  - For duplicate untagged `prompt-cleared` / `permission-cleared` events carrying both `legacy_prompt_id` and `delivery_id` (not committed T5, not staged in `_early_legacy_prompt_clears`):
    1. Positive closed current target state (`target.permission_open === false`, `target.needs_open === false`, `!_legacy_prompt_guard`, `!_prompt_guard`, non-empty `target.needs_card` matching a `thread.cards` entry with `kind === 'needs'`, `reason === 'permission_prompt'`, `session === target.name`, and `answered === true`, plus no unanswered `permission_prompt` `needs` card for `target.name`): retires `legacy_prompt_id` with `delivery_id`, records `delivery_id` in `_applied_prompt_delivery_ids`, sets `_legacy_prompt_clear_acked = true`, and returns `{ ok: true, duplicate: true, applied: true }`.
    2. Provably newer scoped legacy hold (`target._legacy_prompt_guard.legacy_prompt_id !== legacyPromptId` with finite `payload.observed_at < guard.observed_at`): retires `legacy_prompt_id` with `null` delivery ID, records `delivery_id` in `_superseded_prompt_delivery_ids`, leaves `_legacy_prompt_clear_acked` and the active hold untouched, and returns `{ ok: true, duplicate: true, applied: false, superseded: true }`.
  - Refuses recovery (`{ ok: true, duplicate: true, applied: false }`) when `legacy_prompt_id` or `delivery_id` is missing, when `pane_generation` mismatches, when closure fields/card are missing, when an unscoped hold or matching `legacy_prompt_id` hold is open, or when `observed_at` evidence is missing against a newer scoped hold.
- [`viewer/app/sessions.js`](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w45/viewer/app/sessions.js):
  - Updated the `thread.delivered_ids` duplicate prompt branch in `event()` to call `leadInput.resolveDuplicatePromptEvent(thread, existingTarget, payload)` and `await hub.save(thread)` when `changed` is true.
- [`viewer/test/app-durable-lead-delivery.test.js`](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w45/viewer/test/app-durable-lead-delivery.test.js):
  - Added `R7-C: legacy prompt-cleared duplicate recovery after old Hub upgrade` covering positive closed state + Hub restart persistence, superseded different `delivery_id`, provably newer scoped hold returning `superseded: true` with matching `observed_at` vs `applied: false` with missing `observed_at`, unscoped open hold non-recovery, mismatched `pane_generation` non-recovery, missing `needs_card` closure evidence non-recovery, and pre-receipt-capable untagged clear non-migration.

## Validation

1. `node --test viewer/test/app-durable-lead-delivery.test.js`
```text
exit 0
# Subtest: R6-B: real Hub and MachineService restarts clear completion hold on confirmed enrolled stop with no_completion_due and allow one Archive
ok 36 - R6-B: real Hub and MachineService restarts clear completion hold on confirmed enrolled stop with no_completion_due and allow one Archive
  ---
  duration_ms: 1724.611111
  type: 'test'
  ...
# Subtest: R7-C: legacy prompt-cleared duplicate recovery after old Hub upgrade
ok 37 - R7-C: legacy prompt-cleared duplicate recovery after old Hub upgrade
  ---
  duration_ms: 40.017063
  type: 'test'
  ...
```

2. `node "$SCRATCH/legacy-clear-hub-upgrade.cjs"` (actual old Hub `43ff7dd6a0daf6193ac13072a083ce24caee880d` -> new Hub upgrade with real `MachineService`)
```text
repro exit 0
machine: screen startup cleanup failed: wcscreen-cd0425131213.slice
machine service listening on 127.0.0.1:35383
fatal: not a git repository (or any parent up to mount point /)
Stopping at filesystem boundary (GIT_DISCOVERY_ACROSS_FILESYSTEM not set).
{"ok":true,"legacyPromptId":"26685dc1-32e4-4438-8bcd-1527a8c8c0ef","oldCardId":"33e5b1a9-d1ef-43e9-a1b5-ad1063fa5c0e","enrollMode":"enrolled","machineEnrolled":true}
```

3. `node --test machine/test/lead-delivery-integration.test.js machine/test/lead-input.test.js`
```text
machine exit 0
# Subtest: R6-B: GET /v1/lead-input/:name/receipts/:id exposes no_completion_due only for accepted ended stop evidence without completion
ok 18 - R6-B: GET /v1/lead-input/:name/receipts/:id exposes no_completion_due only for accepted ended stop evidence without completion
  ---
  duration_ms: 121.277602
  type: 'test'
  ...
1..18
# tests 18
# suites 0
# pass 18
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4629.849886
```

## Choices

none
