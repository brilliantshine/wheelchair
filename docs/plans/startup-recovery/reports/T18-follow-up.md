# T18 follow-up worker report

Merged worker 26's commit, preserving its connector removal and fixtures. `machine/test/service.test.js` now asserts omitted Kimi login evidence and the legacy false status. `viewer/test/app-signin-diagnosis.test.js` retires the default for the named-slot cases, verifies the restored unknown default blocks diagnosis, and checks the ordinary wait reason for unknown credentials. The existing present-slot and incomplete-inventory cases check unknown evidence.

## Choices

- `viewer/test/app-signin-diagnosis.test.js`: used a separate fixture with the restored default account to verify that its unknown state blocks the named-slot diagnosis.
- `viewer/test/app-signin-diagnosis.test.js`: asserted the existing Kimi-specific wait reason for both unknown credentials and the restored default.

## Validation

The first focused run failed because my initial wait-text expectation omitted “kimi”; I corrected the expected text and the second run passed. No validation remains unperformed.

### `node --check connectors/kimi/machine.js`

```text
exit 0

```

### `node --test machine/test/kimi.test.js machine/test/connectors-contract.test.js viewer/test/app-signin-diagnosis.test.js (first attempt)`

```text
exit 1
  ---
  duration_ms: 472.632741
  type: 'test'
  ...
# Subtest: Spec 1: pending, failed, malformed tool checks and unknown login block diagnosis and preserve through unknowns
ok 50 - Spec 1: pending, failed, malformed tool checks and unknown login block diagnosis and preserve through unknowns
  ---
  duration_ms: 1484.011275
  type: 'test'
  ...
# Subtest: Spec 1: signed-in capacity-blocked ready account disproves diagnosis and populates signedIn
ok 51 - Spec 1: signed-in capacity-blocked ready account disproves diagnosis and populates signedIn
  ---
  duration_ms: 271.794973
  type: 'test'
  ...
# Subtest: Spec 1: signedIn tracks conclusive evidence even when tool temporarily becomes unknown
ok 52 - Spec 1: signedIn tracks conclusive evidence even when tool temporarily becomes unknown
  ---
  duration_ms: 214.991521
  type: 'test'
  ...
# Subtest: Spec 1: two confirmed signed-out accounts with only one having capacity picks the one with room; none with room disproves
ok 53 - Spec 1: two confirmed signed-out accounts with only one having capacity picks the one with room; none with room disproves
  ---
  duration_ms: 317.735631
  type: 'test'
  ...
# Subtest: Spec 1: unseeded named account isolation, failed inventory, and unverified present slots
ok 54 - Spec 1: unseeded named account isolation, failed inventory, and unverified present slots
  ---
  duration_ms: 499.865118
  type: 'test'
  ...
# Subtest: Kimi guidance uses missing named slot evidence, not existing credentials
not ok 55 - Kimi guidance uses missing named slot evidence, not existing credentials
  ---
  duration_ms: 111.501724
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9979df47138b-w27/viewer/test/app-signin-diagnosis.test.js:309:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + 'no kimi account has room'
    - 'no account has room'
          ^
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'no account has room'
  actual: 'no kimi account has room'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9979df47138b-w27/viewer/test/app-signin-diagnosis.test.js:332:12)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# Subtest: Spec 1: legacy status, non-lead roles, and retry-local preflight exclusions do not fabricate observations
ok 56 - Spec 1: legacy status, non-lead roles, and retry-local preflight exclusions do not fabricate observations
  ---
  duration_ms: 588.516452
  type: 'test'
  ...
# Subtest: signInEligibility returns canonical machine and eligible configured unpaused accounts with no network calls
ok 57 - signInEligibility returns canonical machine and eligible configured unpaused accounts with no network calls
  ---
  duration_ms: 393.055356
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 56
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5448.347198
```

### `node --test machine/test/kimi.test.js machine/test/connectors-contract.test.js viewer/test/app-signin-diagnosis.test.js (second attempt)`

```text
exit 0
ok 46 - Kimi version and tool observations reject malformed results
  ---
  duration_ms: 6.083796
  type: 'test'
  ...
# Subtest: Kimi requires strict semver only for explicit version evidence
ok 47 - Kimi requires strict semver only for explicit version evidence
  ---
  duration_ms: 0.486451
  type: 'test'
  ...
# Subtest: Spec 1: confirmed sign-out on ready provider picks first signed-out account with room and preserves wait shape
ok 48 - Spec 1: confirmed sign-out on ready provider picks first signed-out account with room and preserves wait shape
  ---
  duration_ms: 589.750644
  type: 'test'
  ...
# Subtest: Spec 1: missing or outdated fallback tool does not veto ready sign-in path
ok 49 - Spec 1: missing or outdated fallback tool does not veto ready sign-in path
  ---
  duration_ms: 494.687387
  type: 'test'
  ...
# Subtest: Spec 1: pending, failed, malformed tool checks and unknown login block diagnosis and preserve through unknowns
ok 50 - Spec 1: pending, failed, malformed tool checks and unknown login block diagnosis and preserve through unknowns
  ---
  duration_ms: 1535.054608
  type: 'test'
  ...
# Subtest: Spec 1: signed-in capacity-blocked ready account disproves diagnosis and populates signedIn
ok 51 - Spec 1: signed-in capacity-blocked ready account disproves diagnosis and populates signedIn
  ---
  duration_ms: 243.509999
  type: 'test'
  ...
# Subtest: Spec 1: signedIn tracks conclusive evidence even when tool temporarily becomes unknown
ok 52 - Spec 1: signedIn tracks conclusive evidence even when tool temporarily becomes unknown
  ---
  duration_ms: 204.104491
  type: 'test'
  ...
# Subtest: Spec 1: two confirmed signed-out accounts with only one having capacity picks the one with room; none with room disproves
ok 53 - Spec 1: two confirmed signed-out accounts with only one having capacity picks the one with room; none with room disproves
  ---
  duration_ms: 246.732579
  type: 'test'
  ...
# Subtest: Spec 1: unseeded named account isolation, failed inventory, and unverified present slots
ok 54 - Spec 1: unseeded named account isolation, failed inventory, and unverified present slots
  ---
  duration_ms: 541.219568
  type: 'test'
  ...
# Subtest: Kimi guidance uses missing named slot evidence, not existing credentials
ok 55 - Kimi guidance uses missing named slot evidence, not existing credentials
  ---
  duration_ms: 766.9693
  type: 'test'
  ...
# Subtest: Spec 1: legacy status, non-lead roles, and retry-local preflight exclusions do not fabricate observations
ok 56 - Spec 1: legacy status, non-lead roles, and retry-local preflight exclusions do not fabricate observations
  ---
  duration_ms: 472.623963
  type: 'test'
  ...
# Subtest: signInEligibility returns canonical machine and eligible configured unpaused accounts with no network calls
ok 57 - signInEligibility returns canonical machine and eligible configured unpaused accounts with no network calls
  ---
  duration_ms: 359.21515
  type: 'test'
  ...
1..57
# tests 57
# suites 0
# pass 57
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5777.177156
```

### `node --test machine/test/service.test.js machine/test/name-guard.test.js machine/test/kimi.test.js machine/test/pi.test.js`

```text
exit 0
  ---
  duration_ms: 167.500763
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45059
# Subtest: project setup HTTP routes run git and handle collisions and failures
ok 200 - project setup HTTP routes run git and handle collisions and failures
  ---
  duration_ms: 580.557083
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42449
# Subtest: researcher git and multi-repo Windows guards run before operations
ok 201 - researcher git and multi-repo Windows guards run before operations
  ---
  duration_ms: 253.455336
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42615
# Subtest: Codex researcher receives project tools and read-only terminal in both modes
ok 202 - Codex researcher receives project tools and read-only terminal in both modes
  ---
  duration_ms: 422.782185
  type: 'test'
  ...
# Subtest: submit route replays mid-turn sequence and preserves normal responses
ok 203 - submit route replays mid-turn sequence and preserves normal responses
  ---
  duration_ms: 62.886725
  type: 'test'
  ...
# Subtest: turn hooks reserve sequences before asynchronous preparation and persist them
ok 204 - turn hooks reserve sequences before asynchronous preparation and persist them
  ---
  duration_ms: 13.028618
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39311
# Subtest: verifier prompt renders scratch, comparison clone and isolated server guidance
ok 205 - verifier prompt renders scratch, comparison clone and isolated server guidance
  ---
  duration_ms: 202.471785
  type: 'test'
  ...
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# machine: tmux list-sessions failed: exit 1
# Subtest: status reports explicit login_observation, tool_observation and account_inventory without seeding
ok 206 - status reports explicit login_observation, tool_observation and account_inventory without seeding
  ---
  duration_ms: 1444.046224
  type: 'test'
  ...
# Subtest: version observations require complete strict semver for each CLI format
ok 207 - version observations require complete strict semver for each CLI format
  ---
  duration_ms: 1.47291
  type: 'test'
  ...
1..207
# tests 207
# suites 0
# pass 207
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 87958.516392
```

### `git diff --check`

```text
exit 0

```
