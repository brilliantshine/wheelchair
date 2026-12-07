# R3-A — Legacy private notice compatibility

## Changes

- [viewer/app/lead-recovery.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w30/viewer/app/lead-recovery.js#L367-L441):
  - Added `allowUnpinnedPrivateNoticeUnknown = false` option to `reconcileLegacySubmit`.
  - When `sub.state === 'unknown' && allowUnknownClear` and `entry.private_secret_notice` is truthy, `reconcileLegacySubmit` preserves `entry.submit_id` and returns `{ changed: false, unresolved: !allowUnpinnedPrivateNoticeUnknown }`, so callers that do not opt in (such as the periodic `reconcileLegacyEntry` caller in `viewer/app/sessions.js`) keep their existing `{ changed: false, unresolved: true }` behavior.
  - Updated `reconcileQueuedSubmits` to pass `allowUnpinnedPrivateNoticeUnknown: entry._lead_input?.protocol !== 'legacy'` alongside `allowUnknownClear`, so an unpinned private notice whose legacy lookup returns explicit `unknown` keeps its preassigned `submit_id` and returns `{ changed: false, unresolved: false }`.
  - Genuinely pinned legacy entries (`_lead_input.protocol === 'legacy'`, including pinned private notices), transport errors (`!sub`), unresolved enrolled entries (`_lead_input.protocol === 'enrolled'`), positive receipt settlement (`markSubmittedSent` retaining `private_secret_notice: true` for handoff exclusion), and `reconcileSessionReceipts` (`viewer/app/lead-input.js`) are unchanged.

## Validation

```bash
node --test --test-concurrency=2 viewer/test/app-private-secret-card.test.js viewer/test/app-switch.test.js viewer/test/app-durable-lead-delivery.test.js viewer/test/app-live-restart.test.js
```

Output:
```
exit 0
ok 80 - delayed downgrade completion holds queue without interrupting newer accepted Send Now turn or busy 409
  ---
  duration_ms: 120.493263
  type: 'test'
  ...
# Subtest: restart after ambiguous switch response queries GET /switch/:id without starting a new switch
ok 81 - restart after ambiguous switch response queries GET /switch/:id without starting a new switch
  ---
  duration_ms: 91.632314
  type: 'test'
  ...
# Subtest: late evidence after completed switch with unconfirmed effort reassesses destination without capping it
ok 82 - late evidence after completed switch with unconfirmed effort reassesses destination without capping it
  ---
  duration_ms: 91.936217
  type: 'test'
  ...
# Subtest: lost submit response persists submit_id and reconciles accepted message before releasing recovery
ok 83 - lost submit response persists submit_id and reconciles accepted message before releasing recovery
  ---
  duration_ms: 99.577494
  type: 'test'
  ...
# Subtest: failure after earlier switch restores request source, updates one needs card, and resolves on recovery
ok 84 - failure after earlier switch restores request source, updates one needs card, and resolves on recovery
  ---
  duration_ms: 81.915275
  type: 'test'
  ...
# Subtest: protected recovery preserves assistant and project lead scope
ok 85 - protected recovery preserves assistant and project lead scope
  ---
  duration_ms: 93.130919
  type: 'test'
  ...
# Subtest: ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
ok 86 - ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
  ---
  duration_ms: 85.551971
  type: 'test'
  ...
# Subtest: destination reassessment compares against recovered original effort when configured pin is blank
ok 87 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 84.384742
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 88 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 84.158148
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 89 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 78.280593
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 90 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 75.790898
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 91 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 200.722695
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
# duration_ms 21710.068116
```

## Unfinished / Not Done

none

## Choices

- `viewer/app/lead-recovery.js` (`reconcileLegacySubmit`, `reconcileQueuedSubmits`): Gated the unpinned private-notice explicit-`unknown` non-blocking exception behind `allowUnpinnedPrivateNoticeUnknown = false` and enabled it only in `reconcileQueuedSubmits`, preserving the periodic `reconcileLegacySubmit` path (`reconcileLegacyEntry` in `viewer/app/sessions.js`) and `reconcileSessionReceipts` (`viewer/app/lead-input.js`) unchanged.
- `viewer/app/lead-recovery.js` (`reconcileLegacySubmit`): Precedence remains transport error (`!sub` -> `unresolved: true`) and positive receipt (`running`/`done`/`aborted` -> record sent row and remove from queue) before `unknown`; on `unknown`, pinned legacy entries (`_lead_input.protocol === 'legacy'`) keep `allowUnknownClear: false` and `allowUnpinnedPrivateNoticeUnknown: false` and continue blocking switch even for a private notice.
