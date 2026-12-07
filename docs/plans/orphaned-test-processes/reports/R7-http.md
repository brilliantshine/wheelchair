# Remediation R7-http report

Plan: `orphaned-test-processes`
Base commit: `e6bdd981c`

## Changes by file

- [machine/test/service.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w15/machine/test/service.test.js#L146-L157):
  - Updated `service()`'s `close()` helper to call `await closeHttpServer(instance.server)` first (stopping new connections and disposing open sockets immediately) and then drain `while (instance.startingNames.size) await Promise.allSettled([...instance.startingNames.values()])` before `finally { restoreEnv(prior); }` restores `PATH`, `FAKE_LOG`, and `FAKE_PANE`.
- [machine/test/service.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w15/machine/test/service.test.js#L3369-L3371):
  - Switched the context-restart HTTP fixture server teardown from `await new Promise(resolve => server.close(resolve))` to `await closeHttpServer(server)`.
- [machine/test/service.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w15/machine/test/service.test.js#L4227-L4267):
  - Added `service fixture close stops listener before draining held startup and restores env`, holding `env.instance.createWorktree` via `createMockGate`, calling `env.close()` while the start is held, asserting `env.instance.server.listening === false`, a fresh `GET /v1/status` fails with a connection error instead of HTTP 200, the held `POST /v1/sessions` request settles immediately with an error, and `process.env.PATH` still retains `env.fake.bin` until `gate.abort(...)` releases the held start in `finally`, after which `startingNames.size === 0` and `PATH` is restored.
- [machine/test/switch-http.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w15/machine/test/switch-http.test.js#L84-L95):
  - Updated `service()`'s `close()` helper with the same shutdown order: `await closeHttpServer(instance.server)` first, then drain `instance.startingNames`, then `restoreEnv(prior)` in `finally`.
- [machine/test/switch-http.test.js](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-5bf2e9f67161-w15/machine/test/switch-http.test.js#L946-L1004):
  - Added `service fixture close stops listener before draining held startup and restores env` exercising `switch-http.test.js`'s `service()` fixture under the same held `createWorktree` scenario with bounded waits and `finally` abort/cleanup.

## Validation

```text
$ bash machine/test/run.sh machine/test/service.test.js machine/test/switch-http.test.js > "$log" 2>&1; echo "exit $?"; tail -n 80 "$log"
exit 0
  ...
# machine service listening on 127.0.0.1:38629
# machine service listening on 127.0.0.1:33925
# machine service listening on 127.0.0.1:36267
# machine service listening on 127.0.0.1:36667
# machine service listening on 127.0.0.1:33841
# Subtest: protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id
ok 183 - protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id
  ---
  duration_ms: 1866.647399
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46723
# machine service listening on 127.0.0.1:36303
# Subtest: Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
ok 184 - Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation
  ---
  duration_ms: 509.45182
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41275
# machine service listening on 127.0.0.1:46593
# machine service listening on 127.0.0.1:45931
# Subtest: protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart
ok 185 - protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart
  ---
  duration_ms: 521.017995
  type: 'test'
  ...
# machine service listening on 127.0.0.1:32999
# machine service listening on 127.0.0.1:42989
# machine service listening on 127.0.0.1:39935
# machine: injected post-respawn disk write error
# Subtest: protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
ok 186 - protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error
  ---
  duration_ms: 727.703444
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33111
# hook_timing receipt {"stage":"receipt","session":"wc-t-lead","trace_id":"665fa241-7fff-4153-8552-014db32c39fb","bridge_started_at":"2026-12-07T02:17:17.481Z","provider":"codex","provider_event":"agent-turn-complete","machine_received_at":"2026-12-07T02:17:17.501Z","receipt_source":"direct"}
# Subtest: ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
ok 187 - ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn
  ---
  duration_ms: 315.043276
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42265
# Subtest: protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
ok 188 - protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn
  ---
  duration_ms: 255.972827
  type: 'test'
  ...
# machine service listening on 127.0.0.1:38459
# machine service listening on 127.0.0.1:42955
# machine service listening on 127.0.0.1:41299
# Subtest: restart from durable acceptance before launch and again after durable readiness
ok 189 - restart from durable acceptance before launch and again after durable readiness
  ---
  duration_ms: 471.793919
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43013
# Subtest: service fixture close stops listener before draining held startup and restores env
ok 190 - service fixture close stops listener before draining held startup and restores env
  ---
  duration_ms: 90.482922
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
# duration_ms 82754.08884
```

Both new subtests passed (`ok 175` in `machine/test/service.test.js`; `ok 190` in `machine/test/switch-http.test.js`, `90.48ms`).

## Limitations

- Targeted validation ran only `machine/test/service.test.js` and `machine/test/switch-http.test.js` via `bash machine/test/run.sh`; no `full-run.sh` or other suites were run per the brief.

## Choices

- `machine/test/service.test.js` and `machine/test/switch-http.test.js`: Added the held-startup close-order regression test to both files (reusing `createMockGate` in `service.test.js` and an inline bounded gate in `switch-http.test.js`) rather than introducing a shared test helper across files.
