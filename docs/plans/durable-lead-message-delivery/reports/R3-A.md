# R3-A — Legacy private notice compatibility

## Changes

- [viewer/app/lead-recovery.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w30/viewer/app/lead-recovery.js#L405-L412):
  - Updated `reconcileLegacySubmit` so that when `sub.state === 'unknown' && allowUnknownClear` holds and `entry.private_secret_notice` is truthy, it preserves the preassigned `entry.submit_id` and returns `{ changed: false, unresolved: false }` instead of falling through to `{ changed: false, unresolved: true }`.
  - Unpinned non-private-notice entries with `allowUnknownClear` continue deleting `entry.submit_id` and returning `{ changed: true, unresolved: false }`.
  - Genuinely pinned legacy entries (`_lead_input.protocol === 'legacy'`, where `reconcileQueuedSubmits` passes `allowUnknownClear: false`), including pinned private notices, continue returning `{ changed: false, unresolved: true }` on `unknown`.
  - Transport errors (`!sub`), unresolved enrolled entries (`_lead_input.protocol === 'enrolled'`), positive receipt settlement (`markSubmittedSent` retaining `private_secret_notice: true` for handoff exclusion), and `reconcileSessionReceipts` (`viewer/app/lead-input.js`) are unchanged.

## Validation

```bash
node --test --test-concurrency=2 viewer/test/app-private-secret-card.test.js viewer/test/app-switch.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-live-restart.test.js
```

Output:
```
exit 0
ok 80 - delayed downgrade completion holds queue without interrupting newer accepted Send Now turn or busy 409
  ---
  duration_ms: 166.478528
  type: 'test'
  ...
# Subtest: restart after ambiguous switch response queries GET /switch/:id without starting a new switch
ok 81 - restart after ambiguous switch response queries GET /switch/:id without starting a new switch
  ---
  duration_ms: 112.041273
  type: 'test'
  ...
# Subtest: late evidence after completed switch with unconfirmed effort reassesses destination without capping it
ok 82 - late evidence after completed switch with unconfirmed effort reassesses destination without capping it
  ---
  duration_ms: 130.416178
  type: 'test'
  ...
# Subtest: lost submit response persists submit_id and reconciles accepted message before releasing recovery
ok 83 - lost submit response persists submit_id and reconciles accepted message before releasing recovery
  ---
  duration_ms: 120.801832
  type: 'test'
  ...
# Subtest: failure after earlier switch restores request source, updates one needs card, and resolves on recovery
ok 84 - failure after earlier switch restores request source, updates one needs card, and resolves on recovery
  ---
  duration_ms: 110.887369
  type: 'test'
  ...
# Subtest: protected recovery preserves assistant and project lead scope
ok 85 - protected recovery preserves assistant and project lead scope
  ---
  duration_ms: 87.532581
  type: 'test'
  ...
# Subtest: ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
ok 86 - ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
  ---
  duration_ms: 49.132155
  type: 'test'
  ...
# Subtest: destination reassessment compares against recovered original effort when configured pin is blank
ok 87 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 85.75484
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 88 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 63.570788
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 89 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 51.974699
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 90 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 94.131472
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 91 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 194.480702
  type: 'test'
  ...
1..91
# tests 91
# suites 0
# pass 91
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 16760.735608
```

## Unfinished / Not Done

none

## Choices

- `viewer/app/lead-recovery.js` (`reconcileLegacySubmit`): Kept the `entry.private_secret_notice` `unknown` non-blocking branch inside `reconcileLegacySubmit` gated by `allowUnknownClear` rather than duplicating `unknown` handling in `reconcileQueuedSubmits`, so `reconcileQueuedSubmits` and `reconcileLegacyEntry` share one unpinned-vs-pinned precedence rule while `reconcileSessionReceipts` (`viewer/app/lead-input.js`) remains unchanged.
- `viewer/app/lead-recovery.js` (`reconcileLegacySubmit`): Precedence is transport error (`!sub` -> `unresolved: true`) and positive receipt (`running`/`done`/`aborted` -> record sent row and remove from queue) before `unknown`; on `unknown`, `allowUnknownClear === false` (pinned `protocol: 'legacy'`) blocks switch even for a private notice, whereas `allowUnknownClear === true` (unpinned) keeps `submit_id` and returns `unresolved: false` for a private notice or clears `submit_id` for other entries.
