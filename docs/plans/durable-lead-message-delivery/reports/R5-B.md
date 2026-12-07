# R5-B Report — Treat late `tmux buffer failed` 409 as ambiguous and restrict legacy pre-effect 409 classifier

## Changes by file

- `viewer/app/sessions.js`:
  - Audited `isDefiniteLegacyPreEffectError(error)` (`viewer/app/sessions.js:850-862`) against `machine/service.js` and `machine/lib/lead-input.js`:
    - Removed `'tmux buffer failed'` (`409`) from `isDefiniteLegacyPreEffectError` because an older Antigravity machine (`machine/service.js:2632,2705`) can paste and press `Enter` on attempt 0 and then return `409 tmux buffer failed` on a second internal `load-buffer` attempt. Leaving it unclassified keeps `_lead_input.state` in `'possible_dispatch'` so `isLegacyAmbiguousHead` holds and prevents a duplicate `POST`.
    - Restricted the remaining `409` allowlist in `isDefiniteLegacyPreEffectError` to exact deterministic pre-input checks (`error.message === ...`):
      - `'session is compacting'` (`machine/service.js:2558`)
      - `'session is enrolled in lead-input'` (`machine/service.js:2517`)
      - `'thread is archiving'` (`machine/service.js:2520`)
      - `'receipt finalized unsent'` (`machine/lib/lead-input.js:429`)
    - Preserved `ECONNREFUSED`, `400`, `404`, and `422` (all pre-input), made no generic `5xx` assumption, and left the managed Codex idempotent path (`managedEligible` / `usedLegacyFallback`) unchanged.
- `viewer/test/app-hub.test.js`:
  - Updated `submit IDs survive a failed delivery and differ for the next message` (`viewer/test/app-hub.test.js:1397`) to simulate a provably pre-input `409` (`'thread is archiving'`) instead of `'tmux buffer failed'` on the legacy fallback route.
- `viewer/test/app-durable-lead-delivery.test.js`:
  - Updated `R4-A: legacy pre-effect no_effect permits retry while bare 5xx, transport error, and ambiguous 409 hold in possible_dispatch` (`viewer/test/app-durable-lead-delivery.test.js:2548-2655`):
    - Case 1 now uses `'thread is archiving'` (`409`) as the definite pre-input refusal that sets `state: 'no_effect'` and permits retry with the original `submit_id`.
    - Added Case 4 verifying that `'tmux buffer failed'` (`409`) holds in `possible_dispatch` with zero second `POST`.

## Validation

1. `legacy-late-buffer-failure.cjs` against comparison checkout `43ff7dd6a0daf6193ac13072a083ce24caee880d` from candidate worktree cwd:
```
diag exit 0
{"stage":"internal retry failed to load buffer after first Enter","posts":1,"pastes":1,"enters":1,"response":{"status":409,"message":"tmux buffer failed"},"pin":"possible_dispatch"}
{"stage":"after Hub retry","posts":1,"pastes":1,"enters":1,"sameSubmitId":false,"sentRows":0}
```

2. `node --test viewer/test/app-hub.test.js`:
```
app-hub exit 0
ok 159 - sign-in requests: capacity loss clears the target despite an unknown fallback and can recur
  ---
  duration_ms: 456.025525
  type: 'test'
  ...
# Subtest: usage event receipt time is captured before waiting for the thread lock
ok 160 - usage event receipt time is captured before waiting for the thread lock
  ---
  duration_ms: 6.625823
  type: 'test'
  ...
1..160
# tests 160
# suites 0
# pass 160
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 97333.495478
```

3. `node --test viewer/test/app-durable-lead-delivery.test.js`:
```
durable exit 0
ok 31 - R4-A: legacy pre-effect no_effect permits retry while bare 5xx, transport error, and ambiguous 409 hold in possible_dispatch
  ---
  duration_ms: 51.509099
  type: 'test'
  ...
# Subtest: R4-A: physical gate with real MachineService restart across upgrade preserves single paste-buffer and Enter
ok 32 - R4-A: physical gate with real MachineService restart across upgrade preserves single paste-buffer and Enter
  ---
  duration_ms: 76.176897
  type: 'test'
  ...
1..32
# tests 32
# suites 0
# pass 32
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 1784.524117
```

4. `node --test viewer/test/app-durable-delivery-admission.test.js`:
```
admission exit 0
ok 10 - HTTP keys clear a legacy hold during a matching pending enrollment, then use the enrolled guard
  ---
  duration_ms: 375.662712
  type: 'test'
  ...
# Subtest: replacement context exports refresh helpers and keeps receipt coordinates private
ok 11 - replacement context exports refresh helpers and keeps receipt coordinates private
  ---
  duration_ms: 5.484046
  type: 'test'
  ...
1..11
# tests 11
# suites 0
# pass 11
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2100.251111
```

5. `node --test viewer/test/app-compaction.test.js`:
```
compaction exit 0
ok 8 - compaction conflict clears prior submit identity
  ---
  duration_ms: 1.155474
  type: 'test'
  ...
# Subtest: compaction conflict preserves prior submit identity
ok 9 - compaction conflict preserves prior submit identity
  ---
  duration_ms: 0.712004
  type: 'test'
  ...
1..9
# tests 9
# suites 0
# pass 9
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 980.593722
```

6. `node --test viewer/test/app-codex-missed-turn-end.test.js`:
```
codex exit 0
# To /tmp/wc-1000/0aacf8282ee5/wheelchair-test-run-2176653-LhOF4C/app-codex-missed-turn-end-hLet54/origin.git
#  * [new branch]      main -> main
# machine service listening on 127.0.0.1:45281
# machine service listening on 127.0.0.1:36985
# Subtest: enrolled machine and hub restart after lost initial and report acknowledgments (replacement)
ok 14 - enrolled machine and hub restart after lost initial and report acknowledgments (replacement)
  ---
  duration_ms: 14737.853997
  type: 'test'
  ...
1..14
# tests 14
# suites 0
# pass 14
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 147133.966897
```

## Choices

- `viewer/app/sessions.js` (`isDefiniteLegacyPreEffectError`): restricted `409` matching from `msg.includes(...)` to exact string equality (`===`) for `'session is compacting'`, `'session is enrolled in lead-input'`, `'thread is archiving'`, and `'receipt finalized unsent'` so no compound or unexpected `409` message can be misclassified as pre-input.
- `viewer/test/app-hub.test.js` and `viewer/test/app-durable-lead-delivery.test.js`: chose `'thread is archiving'` (`409`) as the provably pre-input refusal for the positive-retry fixtures (rather than `'session is compacting'`, which also sets `target.compacting = true` and would block the immediate retry in `canDeliver`).
