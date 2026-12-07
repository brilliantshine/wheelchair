# Map: session submission and turn completion

Checked against: `c909bb11d2a4a0ffa326f36cbfccf1c68badc3ff` (origin/main; `viewer/` pointers checked against worktree `HEAD` `c4fa550ddff82ebe1ac9c07138a3d6183708d784`).
Files covered: `machine/service.js`, `machine/lib/managed-turns.js`, `machine/lib/hook-in.js`, `machine/lib/hook-post.js`, `connectors/codex/machine.js`, `connectors/codex/managed-turn.js`, `viewer/app/sessions.js`, `viewer/app/hub.js`, `viewer/app/routes.js`, `viewer/pages/thread.js`.

```text
message -> hub queue -> canDeliver() -> machine submit or managedSubmit -> tmux paste + Enter
                           | failure                                          | success
                           -> queue timer retries (5 s)                       -> turn_ended = false
                                                                                     |
CLI hook -> hook.sh -> hook-in.js -> hook-post.js -> /v1/agent/hooks                 |
                                        | (offline)                                  |
                                        -> spool/events -> drainSpool('events')      |
                                                                |                    |
                                                                v                    |
                                              hub event() -> turn_ended = true       |
                                                                ^                    |
managed-turn fallback: retryQueues -> canRecover() -> /v1/managed-turns/:name/recover+
```

`enqueue` persists a per-session queue; `canDeliver` requires a live, ready, non-held session with `turn_ended` (unless `midTurn`) and no superseded `managed_turn_guard` (`viewer/app/sessions.js:740-751`). On submit error, `delivery_error` is saved and the queue remains intact; on success, `deliver` shifts `queue[0]`, sets `turn_ended = false`, records `managed_turn_generation` when returned by `/v1/managed-turns/:name/submit`, and saves (`viewer/app/sessions.js:853-884,891-935,990-1015`).

The 5-second `queueRetryTimer` runs `retryQueues` (`viewer/app/hub.js:132`), which runs `recoverManagedTurn` when `canRecover` passes and then `deliver` when `canDeliver` passes (`viewer/app/sessions.js:1775-1797`). `canRecover` requires `isManagedTurnEligibleSession`, `live`, `ready`, `turn_ended === false`, `managed_turn_generation`, `!held(target)`, and `target.queue?.length` (`viewer/app/sessions.js:765-776`).

Hook-driven CLIs invoke `machine/hook.sh` -> `machine/lib/hook-in.js` -> `machine/lib/hook-post.js`, which translates via `adapter.hookEvent`, attaches `origin` and `hook_timing`, and posts to `/v1/agent/hooks`, spooling to `spool/events` on failure (`machine/hook.sh:1-8`, `machine/lib/hook-in.js:7-19`, `machine/lib/hook-post.js:26-66`). `MachineService.hook` checks `isTurnSuppressed`, increments `turn_end_seq`, runs `onTurnEnded` and `correlateGenuineHook`, sets `turn_active = false`, spools `prepared: true`, and drains `spool/events` to the hub (`machine/service.js:2893-3134`). Hub `event()` deduplicates by `thread.delivered_ids`, checks `turn_end_seq` / `last_turn_id`, sets `turn_ended = true` (which clears `leadWorking()` in `viewer/pages/thread.js:488`), and triggers `deliver` (`viewer/app/sessions.js:1144-1190,1339-1460`).

Not checked: non-Codex connectors (`claude`, `agy`, `kimi`, `pi`), `leadRecovery` switchover internals, and live test execution.
