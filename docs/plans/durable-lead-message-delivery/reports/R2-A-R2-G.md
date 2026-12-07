# R2-A and R2-G

R2-A: `viewer/app/threads.js` saves the older-machine input hold before taking the settings lock, re-reads the coordinator and checks package eligibility under that lock, and clears the hold if dispatch has not begun. `viewer/test/app-durable-delivery-admission.test.js` exercises a real isolated Hub and older machine, reads the hold from disk before dispatch, bounds the wait, and counts one Archive POST.

R2-G: `docs/guide/threads.md` describes enrolled Antigravity terminal submission and the mixed-version legacy path, citing the terminal and machine guards.

## Validation

```text
node --test viewer/test/app-internal-agents.test.js viewer/test/app-durable-delivery-admission.test.js
exit 0
ok 10 - HTTP keys clear a legacy hold during a matching pending enrollment, then use the enrolled guard
  ---
  duration_ms: 199.536244
  type: 'test'
  ...
# Subtest: replacement context exports refresh helpers and keeps receipt coordinates private
ok 11 - replacement context exports refresh helpers and keeps receipt coordinates private
  ---
  duration_ms: 1.142567
  type: 'test'
  ...
# Subtest: source ordering, tracking loss, replay and explicit finished evidence
ok 12 - source ordering, tracking loss, replay and explicit finished evidence
  ---
  duration_ms: 16.534314
  type: 'test'
  ...
# Subtest: bounded retention shares unknown and finished, and working is separate
ok 13 - bounded retention shares unknown and finished, and working is separate
  ---
  duration_ms: 13.286685
  type: 'test'
  ...
# Subtest: serialized event semantics, projection, ownership and stripped sessions
ok 14 - serialized event semantics, projection, ownership and stripped sessions
  ---
  duration_ms: 4.375306
  type: 'test'
  ...
# Subtest: stale tracking loss and source labels cannot overwrite newer evidence
ok 15 - stale tracking loss and source labels cannot overwrite newer evidence
  ---
  duration_ms: 0.69953
  type: 'test'
  ...
# Subtest: late child activity for a stopped parent stays within nonworking retention
ok 16 - late child activity for a stopped parent stays within nonworking retention
  ---
  duration_ms: 1.265583
  type: 'test'
  ...
# Subtest: a delayed Claude start reconciles the known completion before trimming a stopped parent
ok 17 - a delayed Claude start reconciles the known completion before trimming a stopped parent
  ---
  duration_ms: 1.477598
  type: 'test'
  ...
# Subtest: unknown Kimi ending establishes existence and preserves a reported start or finish
ok 18 - unknown Kimi ending establishes existence and preserves a reported start or finish
  ---
  duration_ms: 0.431586
  type: 'test'
  ...
# Subtest: authenticated machine requests serialize child evidence and expose only the Agents projection
ok 19 - authenticated machine requests serialize child evidence and expose only the Agents projection
  ---
  duration_ms: 852.710043
  type: 'test'
  ...
# Subtest: a failed machine listing preserves observation and a recovered live parent loses tracking
ok 20 - a failed machine listing preserves observation and a recovered live parent loses tracking
  ---
  duration_ms: 3.143768
  type: 'test'
  ...
# Subtest: archiving a visible package prunes newly nonworking Internal children before persistence
ok 21 - archiving a visible package prunes newly nonworking Internal children before persistence
  ---
  duration_ms: 895.458049
  type: 'test'
  ...
1..21
# tests 21
# suites 0
# pass 21
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1961.638521
```

```text
node --test viewer/test/app-packages.test.js
exit 0
ok 52 - R11 Open queued behind successful archive rejects
  ---
  duration_ms: 701.174222
  type: 'test'
  ...
# Subtest: R12 equivalent and reordered Done preserve finish but changed merged work supersedes it
ok 53 - R12 equivalent and reordered Done preserve finish but changed merged work supersedes it
  ---
  duration_ms: 792.531477
  type: 'test'
  ...
# Subtest: a late conflicting merge check preserves a finish satisfied by archive alone
ok 54 - a late conflicting merge check preserves a finish satisfied by archive alone
  ---
  duration_ms: 84.554351
  type: 'test'
  ...
# Subtest: R13 reopen committed before serialized finish admission prevents publishing it
ok 55 - R13 reopen committed before serialized finish admission prevents publishing it
  ---
  duration_ms: 32.363998
  type: 'test'
  ...
# Subtest: R14 saved change before reconciliation recovered at restart and sweep
ok 56 - R14 saved change before reconciliation recovered at restart and sweep
  ---
  duration_ms: 1273.446855
  type: 'test'
  ...
# Subtest: R15 a new member change survives cleanup of the processed mark
ok 57 - R15 a new member change survives cleanup of the processed mark
  ---
  duration_ms: 41.728354
  type: 'test'
  ...
# Subtest: R16 an open and withdrawal behind the coordinator lock invalidate the old finish once
ok 58 - R16 an open and withdrawal behind the coordinator lock invalidate the old finish once
  ---
  duration_ms: 36.613393
  type: 'test'
  ...
# Subtest: R17 startup replaces a stale historical stamp and keeps an equivalent historical repost
ok 59 - R17 startup replaces a stale historical stamp and keeps an equivalent historical repost
  ---
  duration_ms: 510.445109
  type: 'test'
  ...
# Subtest: R18 confirmation interrupted before recompute recovers on restart
ok 60 - R18 confirmation interrupted before recompute recovers on restart
  ---
  duration_ms: 1016.156477
  type: 'test'
  ...
# Subtest: R19 transiently blocked unopened dependents wake exactly once on reconciliation
ok 61 - R19 transiently blocked unopened dependents wake exactly once on reconciliation
  ---
  duration_ms: 21.645738
  type: 'test'
  ...
# Subtest: R20 no duplicate finish on replay and stale package_done refuses after re-finish including archive gate
ok 62 - R20 no duplicate finish on replay and stale package_done refuses after re-finish including archive gate
  ---
  duration_ms: 1080.952563
  type: 'test'
  ...
# Subtest: an edited roadmap item starts with its current scope after an unlinked stub was saved
ok 63 - an edited roadmap item starts with its current scope after an unlinked stub was saved
  ---
  duration_ms: 1474.291755
  type: 'test'
  ...
1..63
# tests 63
# suites 0
# pass 63
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 47822.438658
```

## Choices

- `viewer/app/threads.js`: Save the hold before acquiring the settings lock and release it on a pre-dispatch eligibility error.
- `viewer/test/app-durable-delivery-admission.test.js`: Observe the on-disk hold immediately before the prepared call dispatches, using a three-second deadline.

Nothing outstanding.
