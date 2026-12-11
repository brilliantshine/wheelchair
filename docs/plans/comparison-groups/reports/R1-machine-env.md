# R1-7: service fixture environment isolation

Changed `machine/test/service.test.js` to delete `CODEX_HOME` on cleanup when it was originally unset, and otherwise restore its prior value. The production upload-source policy is unchanged.

## Validation

```sh
env -u CODEX_HOME -u CLAUDE_CONFIG_DIR -u KIMI_CODE_HOME -u PI_CODING_AGENT_DIR bash machine/test/run.sh machine/test/service.test.js machine/test/multi-repo-workspace.test.js machine/test/plan-files.test.js machine/test/hook-timing-lookup.test.js machine/test/package.test.js machine/test/assistant.test.js
```

Previously failing cases:

```text
ok 140 - image cards are validated and copied before spooling, including archive ordering
ok 141 - file cards validate before copying and forward sanitized names and sizes
```

Command output (exit and final 80 lines):

```text
exit 0
# machine service listening on 127.0.0.1:33105
# Subtest: succession idle candidate gates input and emits attempt readiness
ok 209 - succession idle candidate gates input and emits attempt readiness
  ---
  duration_ms: 298.283803
  type: 'test'
  ...
# machine service listening on 127.0.0.1:36271
# Subtest: succession fence and terminal abort survive repeated requests
ok 210 - succession fence and terminal abort survive repeated requests
  ---
  duration_ms: 323.225979
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41679
# Subtest: succession fence counts an unacknowledged in-flight card and excludes another session
ok 211 - succession fence counts an unacknowledged in-flight card and excludes another session
  ---
  duration_ms: 174.114861
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38127
# machine service listening on 127.0.0.1:33233
# Subtest: succession decisions survive closing and reopening the machine service
ok 212 - succession decisions survive closing and reopening the machine service
  ---
  duration_ms: 282.04587
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35915
# Subtest: aborted idle start kills a pane that becomes ready late without emitting ready
ok 213 - aborted idle start kills a pane that becomes ready late without emitting ready
  ---
  duration_ms: 168.487957
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44317
# Subtest: archive cancels a dispatched but unregistered gated launch before removing checkout
ok 214 - archive cancels a dispatched but unregistered gated launch before removing checkout
  ---
  duration_ms: 122.040773
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44671
# Subtest: limit hooks remain deliverable for fenced and idle-start leads
ok 215 - limit hooks remain deliverable for fenced and idle-start leads
  ---
  duration_ms: 248.728291
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42841
# Subtest: Codex idle start emits attempt readiness without a role turn
ok 216 - Codex idle start emits attempt readiness without a role turn
  ---
  duration_ms: 153.832256
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37387
# Subtest: kept transcript tail proofs read only appended bytes and reject revisions
ok 217 - kept transcript tail proofs read only appended bytes and reject revisions
  ---
  duration_ms: 140.0191
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38327
# Subtest: gallery relay is synchronous, lead-only and never spooled
ok 218 - gallery relay is synchronous, lead-only and never spooled
  ---
  duration_ms: 260.427806
  type: 'test'
  ...
1..218
# tests 218
# suites 0
# pass 218
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 70958.207119
```

```text
$ git diff --check
exit 0
```

Full run was not run, as instructed.

## Choices

none
