# T2f: old stuck-agent cards

The quiet pass resolves open retired cards and reports any named session still held, using its current state. The real quiet index admits the cards, including on hub startup. The prior hold formats come from `7b19fb0ff~40:viewer/app/delivery-checks.js` (`blocked`) and `sessions.js` (`stuck`).

## Cause

The quiet pass never reconciles retired cards saved before the ladder existed, and its candidate predicate only covers needs-kind retired cards. The reconciliation belongs in `quiet.js` because it owns both the ladder and its work-index predicate; it must inspect the session's current hold rather than infer one from a stale card.

## Coverage

All tests are in `viewer/test/app-quiet.test.js` and go through `checkQuiet` on persisted state.

| Brief | Test |
|---|---|
| 1, a | old retired cards are resolved through the real index without new needs or notices |
| 2, 4, b | old held helpers start a fresh stall and get the full five minutes; old ended lead card reports only a queued lead outside restart hold |
| 3 | old held helpers start a fresh stall and get the full five minutes; old recovered and limited agents and current cards keep their state |
| 5, f | old cards in archived or handed-off threads wait until reopened |
| 6 | old retired cards are resolved through the real index without new needs or notices |
| c, d | old recovered and limited agents and current cards keep their state |
| e | old retired cards are resolved through the real index without new needs or notices |

The helper stop uses the existing private recovery path, whose focused tests are retained. No prior tests were changed or removed.

## Choices

- `quiet.js` uses the existing ended-lead delivery uncertainty and the existing not-sent wording for screen and startup holds.
- `quiet.js` treats retracted or replaced cards as closed, matching the current open-card predicates.
- `app-quiet.test.js` also checks a handed-off thread, unknown prompt reason, and an ended lead with no queue or a restart hold.

## Documentation for T5

- `docs/guide/threads.md:72,130,136,158` describes the retired stuck-screen card as active and instructs the reader to act on it or wait for it to recur.
- `docs/guide/cards.md:37` describes startup holds as system needs cards.
- `viewer/AGENTS.md:45` describes delivery checks as producing stuck-screen cards; its quiet row omits reconciliation of old cards.
- `viewer/app/API.md:324` describes the old stuck-screen card for a model picker.

## Validation

The initial required run failed one new test because it treated the mutating notice derivation as returning a value. The assertion was corrected; the required run passed twice, including after the final production change.

`cd viewer && node --test test/app-quiet.test.js test/app-queue-watchdog.test.js test/app-ended.test.js test/assistant.test.js test/app-project-follow.test.js`

```text
exit 0
ok 189 - settings lock orders admission and concurrent source saves retain both histories
  ---
  duration_ms: 7.719605
  type: 'test'
  ...
# Subtest: notice boundaries exclude unopened stubs, coordinators and handoff imports
ok 190 - notice boundaries exclude unopened stubs, coordinators and handoff imports
  ---
  duration_ms: 16.837731
  type: 'test'
  ...
# Subtest: assistant chat retains notices across hub restart while busy or stopped
ok 191 - assistant chat retains notices across hub restart while busy or stopped
  ---
  duration_ms: 609.204981
  type: 'test'
  ...
# Subtest: sign-in notices: (3) initial vs later diagnosis, (12) assistant restart, (13) opt-out and public payload privacy
ok 192 - sign-in notices: (3) initial vs later diagnosis, (12) assistant restart, (13) opt-out and public payload privacy
  ---
  duration_ms: 101.060461
  type: 'test'
  ...
# Subtest: sign-in notices: a sign-in card and another needs card in one save get their own notices, once
ok 193 - sign-in notices: a sign-in card and another needs card in one save get their own notices, once
  ---
  duration_ms: 0.618705
  type: 'test'
  ...
# Subtest: completion notices are scoped, ordered and do not backfill after opt-out
ok 194 - completion notices are scoped, ordered and do not backfill after opt-out
  ---
  duration_ms: 0.646248
  type: 'test'
  ...
# Subtest: package finish notices cover new finish, stopped, re-finish, disabled interval, historical startup, closing replay, member notices, and privacy
ok 195 - package finish notices cover new finish, stopped, re-finish, disabled interval, historical startup, closing replay, member notices, and privacy
  ---
  duration_ms: 138.941279
  type: 'test'
  ...
# Subtest: assistant notice index avoids archive scans on 304 and invalidates on cross-thread writes/deletions with unseeded fallback
ok 196 - assistant notice index avoids archive scans on 304 and invalidates on cross-thread writes/deletions with unseeded fallback
  ---
  duration_ms: 7.559057
  type: 'test'
  ...
# Subtest: assistant notice index streaming startup seed preserves concurrent writes/deletes without buffering archive
ok 197 - assistant notice index streaming startup seed preserves concurrent writes/deletes without buffering archive
  ---
  duration_ms: 1.673717
  type: 'test'
  ...
# Subtest: retired cards are silent and Restart lead remains a notice
ok 198 - retired cards are silent and Restart lead remains a notice
  ---
  duration_ms: 0.274075
  type: 'test'
  ...
# Subtest: only an unqueued first lead start failure retains its notice
ok 199 - only an unqueued first lead start failure retains its notice
  ---
  duration_ms: 0.254979
  type: 'test'
  ...
# Subtest: first start excludes saved ideas, imports, and sent user messages
ok 200 - first start excludes saved ideas, imports, and sent user messages
  ---
  duration_ms: 0.124799
  type: 'test'
  ...
1..200
# tests 251
# suites 0
# pass 251
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 16499.077429
```

The picker compares commits; it ran after the implementation commit. Its machine name-guard selection is outside this task's viewer area.

`node test-support/pick-tests.js --base 8dcfa838369a0bef492e961fd292a4404ed3a0d7`

```text
exit 0
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-hub-delivery.test.js viewer/test/app-hub-runtime.test.js viewer/test/app-hub.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-lead-succession-init.test.js viewer/test/app-lead-succession-routing.test.js viewer/test/app-lead-succession.test.js viewer/test/app-live-restart.test.js viewer/test/app-message-start.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-quiet.test.js viewer/test/app-switch.test.js viewer/test/project-lead.test.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/name-guard.test.js
```

The selected viewer command above was run exactly as printed:

```text
exit 0
[cache] viewer-node: 0/13 cached (~0.0s CPU saved), 13 to run
  PASS viewer/test/app-queue-watchdog.test.js (0.5s) [1/13]
  PASS viewer/test/app-lead-succession-routing.test.js (0.9s) [2/13]
  PASS viewer/test/app-lead-succession-init.test.js (2.3s) [3/13]
  PASS viewer/test/app-hub-runtime.test.js (3.0s) [4/13]
  PASS viewer/test/app-idle-backstop.test.js (3.9s) [5/13]
  PASS viewer/test/app-switch.test.js (5.9s) [6/13]
  PASS viewer/test/app-live-restart.test.js (6.3s) [7/13]
  PASS viewer/test/app-lead-succession.test.js (6.9s) [8/13]
  PASS viewer/test/app-quiet.test.js (17.7s) [9/13]
  PASS viewer/test/app-hub.test.js (12.6s) [10/13]
  PASS viewer/test/app-message-start.test.js (16.4s) [11/13]
  PASS viewer/test/app-hub-delivery.test.js (17.6s) [12/13]
  PASS viewer/test/project-lead.test.js (83.7s) [13/13]
[cache] viewer-node: 13 passed, 0 failed, 0 cached
```

Initial required run output (the failing assertion was corrected):

```text
exit 1
ok 189 - settings lock orders admission and concurrent source saves retain both histories
  ---
  duration_ms: 9.89339
  type: 'test'
  ...
# Subtest: notice boundaries exclude unopened stubs, coordinators and handoff imports
ok 190 - notice boundaries exclude unopened stubs, coordinators and handoff imports
  ---
  duration_ms: 24.240115
  type: 'test'
  ...
# Subtest: assistant chat retains notices across hub restart while busy or stopped
ok 191 - assistant chat retains notices across hub restart while busy or stopped
  ---
  duration_ms: 866.027735
  type: 'test'
  ...
# Subtest: sign-in notices: (3) initial vs later diagnosis, (12) assistant restart, (13) opt-out and public payload privacy
ok 192 - sign-in notices: (3) initial vs later diagnosis, (12) assistant restart, (13) opt-out and public payload privacy
  ---
  duration_ms: 359.828606
  type: 'test'
  ...
# Subtest: sign-in notices: a sign-in card and another needs card in one save get their own notices, once
ok 193 - sign-in notices: a sign-in card and another needs card in one save get their own notices, once
  ---
  duration_ms: 0.711754
  type: 'test'
  ...
# Subtest: completion notices are scoped, ordered and do not backfill after opt-out
ok 194 - completion notices are scoped, ordered and do not backfill after opt-out
  ---
  duration_ms: 1.001489
  type: 'test'
  ...
# Subtest: package finish notices cover new finish, stopped, re-finish, disabled interval, historical startup, closing replay, member notices, and privacy
ok 195 - package finish notices cover new finish, stopped, re-finish, disabled interval, historical startup, closing replay, member notices, and privacy
  ---
  duration_ms: 175.195676
  type: 'test'
  ...
# Subtest: assistant notice index avoids archive scans on 304 and invalidates on cross-thread writes/deletions with unseeded fallback
ok 196 - assistant notice index avoids archive scans on 304 and invalidates on cross-thread writes/deletions with unseeded fallback
  ---
  duration_ms: 10.47253
  type: 'test'
  ...
# Subtest: assistant notice index streaming startup seed preserves concurrent writes/deletes without buffering archive
ok 197 - assistant notice index streaming startup seed preserves concurrent writes/deletes without buffering archive
  ---
  duration_ms: 2.444465
  type: 'test'
  ...
# Subtest: retired cards are silent and Restart lead remains a notice
ok 198 - retired cards are silent and Restart lead remains a notice
  ---
  duration_ms: 0.447297
  type: 'test'
  ...
# Subtest: only an unqueued first lead start failure retains its notice
ok 199 - only an unqueued first lead start failure retains its notice
  ---
  duration_ms: 0.323069
  type: 'test'
  ...
# Subtest: first start excludes saved ideas, imports, and sent user messages
ok 200 - first start excludes saved ideas, imports, and sent user messages
  ---
  duration_ms: 0.15643
  type: 'test'
  ...
1..200
# tests 251
# suites 0
# pass 250
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 19092.689645
```
