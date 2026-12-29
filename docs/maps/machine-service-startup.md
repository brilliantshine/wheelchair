# Machine service startup and shutdown

Checked against `6f25a05755ea52d8dfaad79ad7d024495d552aef`; `machine/service.js`, `machine/lib/native/lead.js`.

```text
CLI arguments -> constructor -> init and recovery -> bind HTTP -> timers -> spool drains
                                   |                         |
                              periodic work             server close -> timer cleanup
```

The main guard parses argv and calls `listen`; importing exports the class and four helpers without starting the server (`machine/service.js:9370-9374`). The constructor picks roots and temp cleanup, constructs the managers, initializes in-memory maps and promises, and captures Git HEAD once as the running version (`machine/service.js:588-720`). Some callbacks reference managers initialized later and execute after construction, so initialization order and callback timing matter (`machine/service.js:624`, `machine/service.js:690-720`).

`listen` waits for `init` before constructing and binding HTTP (`machine/service.js:9328-9331`). In `init`, state directory and project-tool temporary cleanup precede reading and rewriting configuration; aside, sudo, commands and sessions load next, with instance and parent-identity backfills persisted before succession, archive markers and retired restart records are restored (`machine/service.js:1224-1271`). Writer ledger, native owners and confirmed archive load before version checks, message-start replay under session then hook locks, tmux recovery, planning cleanup and protected-switch recovery (`machine/service.js:1272-1289`). Temporary sweep starts; screens and Windows start and receive periodic sweeps; spool directories are made before offline hook preparation, pending lead-input recovery, lost-pane reconciliation, archived-result recovery, terminal startup reconciliation and compaction recovery (`machine/service.js:1289-1316`). Readiness, steps/internal-agent/lost-worker reconciliation, native-owner pump, turn, trust, tool and transcript-hash timers then start (`machine/service.js:1317-1352`).

After bind, the actual port replaces the configured port in memory, comparison wakes, and comparison/verifier-report, spool, structured hook, sudo, command and confirmed-archive timers start. Archive ticks immediately. Close handlers clear timers, close internal-agent watchers, stop screen timers and compaction watchers (`machine/service.js:9332-9365`). Finally the service logs the listening address and awaits initial event then card spool drains (`machine/service.js:9366-9367`). Several `init` timers begin before bind; a failed bind follows a different path from normal close.

`ROOT` is derived from `__dirname`; moving it changes repository resolution (`machine/service.js:94`). Two launch command paths also resolve scripts relative to `__dirname` (`machine/service.js:2864`, `machine/service.js:3322`). Native lead lazily requires the service's `commandAsync` export (`machine/lib/native/lead.js:579`), so moving it without considering load order can alter the circular dependency. `require.main` and argv belong to the entrypoint, not imports (`machine/service.js:9370-9374`).

## Not checked

The internals of every called recovery routine and shutdown of external child processes.
