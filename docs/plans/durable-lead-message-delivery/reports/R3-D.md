# R3-D report

- `viewer/app/sessions.js`: persist a separate completion hold for positively acknowledged pinned legacy ordinary input, and retire it only on applicable completion evidence. Respect the prior sequence, pane, explicit submission identity, and enrolled turn ownership.
- `viewer/app/lead-input.js`: include the persisted legacy hold in delivery and Archive guards and hide it from public session state.
- `viewer/test/app-durable-lead-delivery.test.js`: exercise real Hub Archive admission across restart, stale and untagged completion, and normal queue progress.

## Validation

`node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-switch.test.js`

```
exit 0
ok 56 - delayed downgrade completion holds queue without interrupting newer accepted Send Now turn or busy 409
  ---
  duration_ms: 140.404184
  type: 'test'
  ...
# Subtest: restart after ambiguous switch response queries GET /switch/:id without starting a new switch
ok 57 - restart after ambiguous switch response queries GET /switch/:id without starting a new switch
  ---
  duration_ms: 104.520474
  type: 'test'
  ...
# Subtest: late evidence after completed switch with unconfirmed effort reassesses destination without capping it
ok 58 - late evidence after completed switch with unconfirmed effort reassesses destination without capping it
  ---
  duration_ms: 133.946115
  type: 'test'
  ...
# Subtest: lost submit response persists submit_id and reconciles accepted message before releasing recovery
ok 59 - lost submit response persists submit_id and reconciles accepted message before releasing recovery
  ---
  duration_ms: 130.075901
  type: 'test'
  ...
# Subtest: failure after earlier switch restores request source, updates one needs card, and resolves on recovery
ok 60 - failure after earlier switch restores request source, updates one needs card, and resolves on recovery
  ---
  duration_ms: 77.263915
  type: 'test'
  ...
# Subtest: protected recovery preserves assistant and project lead scope
ok 61 - protected recovery preserves assistant and project lead scope
  ---
  duration_ms: 115.436695
  type: 'test'
  ...
# Subtest: ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
ok 62 - ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
  ---
  duration_ms: 99.323464
  type: 'test'
  ...
# Subtest: destination reassessment compares against recovered original effort when configured pin is blank
ok 63 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 180.352311
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 64 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 115.216143
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 65 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 82.826286
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 66 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 74.971506
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 67 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 287.287708
  type: 'test'
  ...
1..67
# tests 67
# suites 0
# pass 67
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7891.242248
```

## Choices

- `sessions.js`: retain a distinct legacy hold rather than replacing an enrolled hold; use available start and previously applied sequence and pane as evidence boundaries, and allow the older untagged turn-ended dialect when no competing enrolled turn exists.
- Test fixture: add a fake machine Archive counter and a separate ordinary queue progress case.

No lead-recovery.js changes were made.
