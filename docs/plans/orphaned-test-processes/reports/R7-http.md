# Remediation R7-http report

Plan: `orphaned-test-processes`
Base commit: `e6bdd981c`

## Changes by file

- [machine/test/service.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w15/machine/test/service.test.js#L146-L157):
  - Updated `service()`'s `close()` helper to call `await closeHttpServer(instance.server)` first (stopping new connections and disposing open sockets immediately) and then drain `while (instance.startingNames.size) await Promise.allSettled([...instance.startingNames.values()])` before `finally { restoreEnv(prior); }` restores `PATH`, `FAKE_LOG`, and `FAKE_PANE`.
- [machine/test/service.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w15/machine/test/service.test.js#L3369-L3371):
  - Switched the context-restart HTTP fixture server teardown from `await new Promise(resolve => server.close(resolve))` to `await closeHttpServer(server)`.
- [machine/test/service.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w15/machine/test/service.test.js#L4227-L4267):
  - Added `service fixture close stops listener before draining held startup and restores env`, holding `env.instance.createWorktree` via `createMockGate`, calling `env.close()` while the start is held, asserting `env.instance.server.listening === false` immediately, verifying a bounded `GET /v1/status` (`AbortSignal.timeout(1000)`) fails with `ECONNREFUSED` (not `TimeoutError`), observing the held `POST /v1/sessions` request settle immediately with an error (clearing the race timer in `finally`), verifying `process.env.PATH` still retains `env.fake.bin` until `gate.abort(...)` releases the held start in `finally` without swallowing `env.close()` errors, and confirming `startingNames.size === 0` and `PATH` restoration afterward.
- [machine/test/switch-http.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w15/machine/test/switch-http.test.js#L84-L95):
  - Updated `service()`'s `close()` helper with the same shutdown order: `await closeHttpServer(instance.server)` first, then drain `instance.startingNames`, then `restoreEnv(prior)` in `finally`.
- [machine/test/switch-http.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w15/machine/test/switch-http.test.js#L946-L1004):
  - Added `service fixture close stops listener before draining held startup and restores env` exercising `switch-http.test.js`'s `service()` fixture under the same held `createWorktree` scenario with bounded waits and `finally` abort/cleanup.

## Validation

```text
$ bash machine/test/run.sh machine/test/service.test.js machine/test/switch-http.test.js > "$log" 2>&1; echo "exit $?"; tail -n 80 "$log"
exit 0
  ...
# machine service listening on 127.0.0.1:44169
# machine service listening on 127.0.0.1:33757
# machine service listening on 127.0.0.1:39965
# machine service listening on 127.0.0.1:33879
# machine service listening on 127.0.0.1:36253
# Subtest: protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id
ok 183 - protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id
  ---
  duration_ms: 1907.337734
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35897
# machine service listening on 127.0.0.1:41209
# Subtest: Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
ok 184 - Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
  ---
  duration_ms: 608.02058
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37741
# machine service listening on 127.0.0.1:44973
# machine service listening on 127.0.0.1:38793
# Subtest: protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart
ok 185 - protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart
  ---
  duration_ms: 653.654433
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37247
# machine service listening on 127.0.0.1:40273
# machine service listening on 127.0.0.1:46737
# machine: injected post-respawn disk write error
# Subtest: protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
ok 186 - protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
  ---
  duration_ms: 675.884364
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43241
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","trace_id":"a9a1bf33-92b3-4b47-918b-9376859146ba","bridge_started_at":"2026-12-07T02:19:35.841Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-07T02:19:35.865Z","receipt_source":"direct"}
# Subtest: ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
ok 187 - ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
  ---
  duration_ms: 338.900272
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45219
# Subtest: protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
ok 188 - protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
  ---
  duration_ms: 282.771776
  type: 'test'
  ...
# machine service listening on 127.0.0.1:37143
# machine service listening on 127.0.0.1:38941
# machine service listening on 127.0.0.1:33023
# Subtest: restart from durable acceptance before launch and again after durable readiness
ok 189 - restart from durable acceptance before launch and again after durable readiness
  ---
  duration_ms: 412.818809
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38359
# Subtest: service fixture close stops listener before draining held startup and restores env
ok 190 - service fixture close stops listener before draining held startup and restores env
  ---
  duration_ms: 86.00611
  type: 'test'
  ...
1..190
# tests 190
# suites 0
# pass 190
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 73899.525242
```

Both new subtests passed (`ok 175` in `machine/test/service.test.js`; `ok 190` in `machine/test/switch-http.test.js`, `86.01ms`).

## Limitations

- Targeted validation ran only `machine/test/service.test.js` and `machine/test/switch-http.test.js` via `bash machine/test/run.sh`; no `full-run.sh` or other suites were run per the brief.

## Choices

- `machine/test/service.test.js` and `machine/test/switch-http.test.js`: Added the held-startup close-order regression test to both files (reusing `createMockGate` in `service.test.js` and an inline bounded gate in `switch-http.test.js`) rather than introducing a shared test helper across files.
