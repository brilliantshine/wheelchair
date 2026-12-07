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

## Follow-up

The hold now follows actual ordinary dispatch and is installed only in the active acknowledgment branch. A single matcher enforces submission, sequence, pane and enrolled-turn boundaries before clearing the active legacy submission; bare terminal hooks are supported. Added deferred Send now and stale-event cases.

Choices: Treat a bare matching legacy limit-hit as completion only when the legacy hold owns it, leaving ordinary invalid limit trace behavior unchanged.

`node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-switch.test.js viewer/test/app-hub.test.js`

```
exit 1
ok 217 - delayed downgrade completion holds queue without interrupting newer accepted Send Now turn or busy 409
  ---
  duration_ms: 163.209888
  type: 'test'
  ...
# Subtest: restart after ambiguous switch response queries GET /switch/:id without starting a new switch
ok 218 - restart after ambiguous switch response queries GET /switch/:id without starting a new switch
  ---
  duration_ms: 113.621433
  type: 'test'
  ...
# Subtest: late evidence after completed switch with unconfirmed effort reassesses destination without capping it
ok 219 - late evidence after completed switch with unconfirmed effort reassesses destination without capping it
  ---
  duration_ms: 98.803732
  type: 'test'
  ...
# Subtest: lost submit response persists submit_id and reconciles accepted message before releasing recovery
ok 220 - lost submit response persists submit_id and reconciles accepted message before releasing recovery
  ---
  duration_ms: 115.086333
  type: 'test'
  ...
# Subtest: failure after earlier switch restores request source, updates one needs card, and resolves on recovery
ok 221 - failure after earlier switch restores request source, updates one needs card, and resolves on recovery
  ---
  duration_ms: 81.82202
  type: 'test'
  ...
# Subtest: protected recovery preserves assistant and project lead scope
ok 222 - protected recovery preserves assistant and project lead scope
  ---
  duration_ms: 99.342555
  type: 'test'
  ...
# Subtest: ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
ok 223 - ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
  ---
  duration_ms: 56.559395
  type: 'test'
  ...
# Subtest: destination reassessment compares against recovered original effort when configured pin is blank
ok 224 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 66.722629
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 225 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 55.024671
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 226 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 67.979329
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 227 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 83.321376
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 228 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 202.910145
  type: 'test'
  ...
1..228
# tests 228
# suites 0
# pass 226
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 229364.646635
```

`same combined command (rerun)`

```
exit 1
ok 217 - delayed downgrade completion holds queue without interrupting newer accepted Send Now turn or busy 409
  ---
  duration_ms: 161.755514
  type: 'test'
  ...
# Subtest: restart after ambiguous switch response queries GET /switch/:id without starting a new switch
ok 218 - restart after ambiguous switch response queries GET /switch/:id without starting a new switch
  ---
  duration_ms: 121.266725
  type: 'test'
  ...
# Subtest: late evidence after completed switch with unconfirmed effort reassesses destination without capping it
ok 219 - late evidence after completed switch with unconfirmed effort reassesses destination without capping it
  ---
  duration_ms: 138.157848
  type: 'test'
  ...
# Subtest: lost submit response persists submit_id and reconciles accepted message before releasing recovery
ok 220 - lost submit response persists submit_id and reconciles accepted message before releasing recovery
  ---
  duration_ms: 184.849964
  type: 'test'
  ...
# Subtest: failure after earlier switch restores request source, updates one needs card, and resolves on recovery
ok 221 - failure after earlier switch restores request source, updates one needs card, and resolves on recovery
  ---
  duration_ms: 95.198651
  type: 'test'
  ...
# Subtest: protected recovery preserves assistant and project lead scope
ok 222 - protected recovery preserves assistant and project lead scope
  ---
  duration_ms: 88.501318
  type: 'test'
  ...
# Subtest: ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
ok 223 - ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
  ---
  duration_ms: 85.760091
  type: 'test'
  ...
# Subtest: destination reassessment compares against recovered original effort when configured pin is blank
ok 224 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 140.726956
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 225 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 101.2365
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 226 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 95.919504
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 227 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 75.672855
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 228 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 292.40941
  type: 'test'
  ...
1..228
# tests 228
# suites 0
# pass 226
# fail 2
# cancelled 0
# skipped 0
# todo 0
# duration_ms 211999.686461
```

`node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-switch.test.js`

```
exit 0
ok 57 - delayed downgrade completion holds queue without interrupting newer accepted Send Now turn or busy 409
  ---
  duration_ms: 136.57394
  type: 'test'
  ...
# Subtest: restart after ambiguous switch response queries GET /switch/:id without starting a new switch
ok 58 - restart after ambiguous switch response queries GET /switch/:id without starting a new switch
  ---
  duration_ms: 94.490121
  type: 'test'
  ...
# Subtest: late evidence after completed switch with unconfirmed effort reassesses destination without capping it
ok 59 - late evidence after completed switch with unconfirmed effort reassesses destination without capping it
  ---
  duration_ms: 98.17179
  type: 'test'
  ...
# Subtest: lost submit response persists submit_id and reconciles accepted message before releasing recovery
ok 60 - lost submit response persists submit_id and reconciles accepted message before releasing recovery
  ---
  duration_ms: 92.835869
  type: 'test'
  ...
# Subtest: failure after earlier switch restores request source, updates one needs card, and resolves on recovery
ok 61 - failure after earlier switch restores request source, updates one needs card, and resolves on recovery
  ---
  duration_ms: 77.830529
  type: 'test'
  ...
# Subtest: protected recovery preserves assistant and project lead scope
ok 62 - protected recovery preserves assistant and project lead scope
  ---
  duration_ms: 83.149527
  type: 'test'
  ...
# Subtest: ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
ok 63 - ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
  ---
  duration_ms: 57.925633
  type: 'test'
  ...
# Subtest: destination reassessment compares against recovered original effort when configured pin is blank
ok 64 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 66.009383
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 65 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 48.474022
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 66 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 47.017008
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 67 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 43.336621
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 68 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 166.189755
  type: 'test'
  ...
1..68
# tests 68
# suites 0
# pass 68
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6400.157691
```

`node --test --test-name-pattern='applied trace covers Claude turn-failed' viewer/test/app-hub.test.js`

```
exit 0
TAP version 13
# Subtest: applied trace covers Claude turn-failed and valid limit-hit, and skips invalid limit-hit and unrecognized types
ok 1 - applied trace covers Claude turn-failed and valid limit-hit, and skips invalid limit-hit and unrecognized types
  ---
  duration_ms: 679.863647
  type: 'test'
  ...
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 894.102598
```

The combined gate failed twice at app-hub.test.js:1408: its fixture marks the accepted legacy turn idle without sending completion. Requested permission from sub-lead to update this out-of-boundary fixture. The first run also exposed a missing model in the new fixture, fixed before the rerun. The rerun also exposed invalid limit tracing while edits were in progress; the limit change was restricted to owned legacy completion and the trace case passed in isolation. The last owned-suite and trace runs cover the final code.

## Authorized Hub fixture correction

`viewer/test/app-hub.test.js`: replace the direct idle mutation after the accepted retry with a real turn-ended event. The original six POST and identity assertions remain unchanged. No other Hub cases failed.

`node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-switch.test.js viewer/test/app-hub.test.js`

```
exit 0
ok 217 - delayed downgrade completion holds queue without interrupting newer accepted Send Now turn or busy 409
  ---
  duration_ms: 134.608062
  type: 'test'
  ...
# Subtest: restart after ambiguous switch response queries GET /switch/:id without starting a new switch
ok 218 - restart after ambiguous switch response queries GET /switch/:id without starting a new switch
  ---
  duration_ms: 121.384017
  type: 'test'
  ...
# Subtest: late evidence after completed switch with unconfirmed effort reassesses destination without capping it
ok 219 - late evidence after completed switch with unconfirmed effort reassesses destination without capping it
  ---
  duration_ms: 83.420982
  type: 'test'
  ...
# Subtest: lost submit response persists submit_id and reconciles accepted message before releasing recovery
ok 220 - lost submit response persists submit_id and reconciles accepted message before releasing recovery
  ---
  duration_ms: 125.25587
  type: 'test'
  ...
# Subtest: failure after earlier switch restores request source, updates one needs card, and resolves on recovery
ok 221 - failure after earlier switch restores request source, updates one needs card, and resolves on recovery
  ---
  duration_ms: 90.758599
  type: 'test'
  ...
# Subtest: protected recovery preserves assistant and project lead scope
ok 222 - protected recovery preserves assistant and project lead scope
  ---
  duration_ms: 98.231798
  type: 'test'
  ...
# Subtest: ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
ok 223 - ordinary switch POST rejection with attached downgrade_evidence establishes protected hold with queue and effort
  ---
  duration_ms: 73.29188
  type: 'test'
  ...
# Subtest: destination reassessment compares against recovered original effort when configured pin is blank
ok 224 - destination reassessment compares against recovered original effort when configured pin is blank
  ---
  duration_ms: 61.109063
  type: 'test'
  ...
# Subtest: ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
ok 225 - ordinary switch rollback uses classified ordinary reset instead of later unclassified general cap
  ---
  duration_ms: 61.182274
  type: 'test'
  ...
# Subtest: legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
ok 226 - legacy active cap followed by classified ordinary no-window reading uses one-hour fallback
  ---
  duration_ms: 46.531033
  type: 'test'
  ...
# Subtest: durable ready outcome effort overrides null hub request in continuation and saved source_effort
ok 227 - durable ready outcome effort overrides null hub request in continuation and saved source_effort
  ---
  duration_ms: 47.199435
  type: 'test'
  ...
# Subtest: subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
ok 228 - subsequent downgrade after machine-confirmed high launch keeps high effort over copied low context
  ---
  duration_ms: 153.052293
  type: 'test'
  ...
1..228
# tests 228
# suites 0
# pass 228
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 157057.713465
```

Choices: none beyond the authorized fixture correction.
