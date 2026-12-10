# R6-1 delayed intake

- `viewer/test/helpers/real-machine.js`: added an optional pre-start callback to seed state and supply fixture-specific server environment; existing callers retain their defaults.
- `viewer/test/app-comparison-publication-integration.test.js`: seeded the empty thread, comparison bindings, machine sessions and original capture before startup. The running hub is the sole subsequent thread writer; read-only disk observations wait for its retry timer. Check Once Built 1 and the separate Check 4 fixture remain intact.

## Validation

`npm --prefix viewer test -- test/app-comparison-publication-integration.test.js test/app-comparison-launch-integration.test.js test/app-comparison-fallback.test.js test/app-uploads-archive.test.js`

```text
exit 0
# Subtest: real Hub <-> real MachineService HTTP omission works end to end for Case 2 with stopped + abandoned slot 2
ok 5 - real Hub <-> real MachineService HTTP omission works end to end for Case 2 with stopped + abandoned slot 2
  ---
  duration_ms: 1147.954648
  type: 'test'
  ...
# Subtest: a different registered machine cannot open or bind another machine’s roster
ok 6 - a different registered machine cannot open or bind another machine’s roster
  ---
  duration_ms: 3813.529997
  type: 'test'
  ...
# Subtest: HTTP roster replay and exact child bindings survive lost launch response
ok 7 - HTTP roster replay and exact child bindings survive lost launch response
  ---
  duration_ms: 9108.647792
  type: 'test'
  ...
# Subtest: replacement inherits trusted standalone lineage without requester pointers
ok 8 - replacement inherits trusted standalone lineage without requester pointers
  ---
  duration_ms: 4761.55143
  type: 'test'
  ...
# Subtest: authenticated comparison survives ended sharing session and existing Archive keeps the stored owner
ok 9 - authenticated comparison survives ended sharing session and existing Archive keeps the stored owner
  ---
  duration_ms: 1614.92522
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42015
# Subtest: real machine and hub deliver the original stopped verifier capture after delayed intake
ok 10 - real machine and hub deliver the original stopped verifier capture after delayed intake
  ---
  duration_ms: 1353.026054
  type: 'test'
  ...
# Subtest: authorized pair check distinguishes sanitized refusal from intentional unavailability
ok 11 - authorized pair check distinguishes sanitized refusal from intentional unavailability
  ---
  duration_ms: 3.964719
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37331
# Subtest: archive through the hub cancels a stalled upload to the real machine
ok 12 - archive through the hub cancels a stalled upload to the real machine
  ---
  duration_ms: 8234.144827
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45741
# Subtest: a lead still waiting takes uploads on the real machine
ok 13 - a lead still waiting takes uploads on the real machine
  ---
  duration_ms: 2396.852528
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42229
# Subtest: a lead still starting takes uploads on the real machine
ok 14 - a lead still starting takes uploads on the real machine
  ---
  duration_ms: 2453.569289
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43517
# Subtest: archiving an unopened saved stub removes its machine uploads
ok 15 - archiving an unopened saved stub removes its machine uploads
  ---
  duration_ms: 991.055687
  type: 'test'
  ...
1..15
# tests 15
# suites 0
# pass 15
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 18004.386882
```

Twelve isolated processes, each running `node --test --test-name-pattern='^real machine and hub deliver the original stopped verifier capture after delayed intake$' viewer/test/app-comparison-publication-integration.test.js`:

```text
repeat 1 exit 0
  duration_ms: 1290.045477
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
# duration_ms 1525.988987
repeat 2 exit 0
  duration_ms: 1642.58335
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
# duration_ms 1917.025974
repeat 3 exit 0
  duration_ms: 1309.82155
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
# duration_ms 1582.180209
repeat 4 exit 0
  duration_ms: 1482.568385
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
# duration_ms 1746.152054
repeat 5 exit 0
  duration_ms: 1027.903296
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
# duration_ms 1227.493083
repeat 6 exit 0
  duration_ms: 1250.240753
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
# duration_ms 1477.102486
repeat 7 exit 0
  duration_ms: 1223.490328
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
# duration_ms 1620.433487
repeat 8 exit 0
  duration_ms: 1220.548269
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
# duration_ms 1476.660316
repeat 9 exit 0
  duration_ms: 1162.902543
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
# duration_ms 1426.979128
repeat 10 exit 0
  duration_ms: 1136.572255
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
# duration_ms 1364.911508
repeat 11 exit 0
  duration_ms: 951.116047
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
# duration_ms 1241.303639
repeat 12 exit 0
  duration_ms: 1266.297455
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
# duration_ms 1502.294897
```

`git diff --check`

```text
exit 0
```

No full run was performed, as instructed. Nothing else remains untested under the brief.

## Choices

- `real-machine.js`: returned callback seed data and allowed its `env` field to configure the child, keeping the seam optional for existing callers.
- Delayed intake fixture: used a 100 ms retry interval and a 10 second observation deadline to exercise the real timer with bounded waiting.
