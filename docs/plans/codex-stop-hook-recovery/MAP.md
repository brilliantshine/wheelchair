# Map: Codex stop hook and managed-turn recovery

Checked against worktree `HEAD` `c4fa550ddff82ebe1ac9c07138a3d6183708d784` (`origin/main` `c909bb11d2a4a0ffa326f36cbfccf1c68badc3ff`; `machine/` and `connectors/` match `origin/main`). Reused and updated `docs/maps/session-submit-turns.md`; checked `docs/plans/codex-missed-turn-end/MAP.md` against this branch.

## Path 1: Codex launch/resume, hook config/trust, and delivery/dedupe

```text
startNamed -> seed(config.toml) -> command(-c notify, -c trust) -> tmux / respawn-pane (resume)
   |
   +--> turn ends -> Codex legacy_notify -> hook.sh <cli> <session> <json>
   |       -> hook-in.js (last-arg) -> hook-post.js -> POST /v1/agent/hooks (or spool/events)
   |       -> MachineService.hook(): isTurnSuppressed -> onTurnEnded -> correlateGenuineHook
   |       -> spool/events -> drainSpool('events') -> Hub event() [delivered_ids, turn_end_seq]
   |
   +--> (codex 0.172.0 observed, unwired) Stop hook in hooks.json -> stdin JSON -> exit 0 (no interrupt)
```

1. **Managed Codex launch and resume**:
   - `startNamed()` creates/seeds `dir` via `adapter.seed(dir, account.id)` (`machine/service.js:1145-1150`, `connectors/codex/machine.js:548`), which writes `config.toml` (`cli_auth_credentials_store = "file"`, `flag: 'wx'`) and symlinks `AGENTS.md` (`connectors/common.js:10-16`). Codex has no `prepare()` hook.
   - `prepareLaunch()` builds `launchEnv` (`WHEELCHAIR_STATE_DIR`, `WHEELCHAIR_MACHINE_ORIGIN`, `WHEELCHAIR_ACCOUNT`, `WHEELCHAIR_PANE_GENERATION`, `WHEELCHAIR_SESSION_TOKEN`, `CODEX_HOME`, `TMPDIR`) (`machine/service.js:1175-1183,1747,1766`). `codex` manifest omits `sessionNameEnv`, so `WHEELCHAIR_SESSION_NAME` is not set.
   - `command()` (`connectors/codex/machine.js:474-527`) passes `-c projects={"<worktree>"={trust_level="trusted"}}` (or `"untrusted"` for `project_lead`), `-c notify=["<root>/machine/hook.sh","codex","<session.name>"]`, `-c check_for_update_on_startup=false`, sandbox/access flags, model/effort/compaction overrides, and MCP `-c` overrides. On live-switch resume (`machine/service.js:1501,1512`), `command()` appends `'resume', session.codex_thread_id` (`525`) and `tmux respawn-pane -k` relaunches the pane with `pending_initial = ''` (`1770`).

2. **Installed CLI (`codex-cli 0.172.0`) and Stop hook vs legacy `notify`**:
   - Local binary: `/home/collin/.local/bin/codex` -> `/home/collin/.codex/packages/standalone/current/bin/codex` (`codex-cli 0.172.0`). `codex features list` shows `hooks` is `stable` (`true`); `plugin_hooks` is `removed` (`false`).
   - **Legacy `notify`** (currently used by wheelchair): configured via `-c notify=[...]` (`hooks/src/legacy_notify.rs` in binary), passes JSON as the **last CLI argument** (`connectors/codex/manifest.js:153` `hook.payload: "last-arg"`) with `type: "agent-turn-complete"`, `turn-id`, `thread-id`, `input-messages`, `last-assistant-message` (`connectors/codex/machine.js:428-431,531`).
   - **Structured `Stop` hook** (observed in `codex-cli 0.172.0` binary and `codex --help`; **untested at runtime and unwired in wheelchair**):
     - Configured in `hooks.json` (`$CODEX_HOME/hooks.json`, `/etc/codex/hooks.json`, or `<trusted-repo>/.codex/hooks.json`).
     - **Trust**: `0.172.0` enforces persisted `hook-trust` for `hooks.json` sources unless `--dangerously-bypass-hook-trust` is passed (`codex --help`: `"Run enabled hooks without requiring persisted hook trust for this invocation"`). Project `.codex/hooks.json` also requires `trust_level="trusted"`.
     - **Payload**: delivered on **stdin** (not `last-arg`) matching the `Stop` schema in the `0.172.0` binary: `cwd`, `hook_event_name: "Stop"`, `last_assistant_message` (nullable), `model`, `permission_mode`, `session_id`, `stop_hook_active` (bool), `transcript_path` (nullable), and `turn_id` (`"Codex extension: expose the active turn id to internal turn-scoped hooks."`).
     - **Clean exit & diagnostics**: In `0.172.0` (`StopCommandOutputWire`), exiting `0` without `decision: "block"` / `continue: false` does **not** interrupt Codex or inject a continuation prompt (exit `2` expects a continuation prompt on stderr). Thus `hook.sh` / `hook-in.js` / `hook-post.js` exiting `0` after writing logs/breadcrumbs/spool preserves diagnostic evidence without interrupting Codex.
   - **Older CLI constraints**: Older `codex-cli` versions without `hooks` reject `--dangerously-bypass-hook-trust`; `codex` manifest currently sets `capabilities.versionCheck: false` (`connectors/codex/manifest.js:23`) and a single static `hook.payload` (`"last-arg"`, `153`), so supporting both `Stop` (stdin) and legacy `notify` (`last-arg`) requires dual payload handling or CLI capability/version gating.

3. **`hook.sh`, delivery/spooling, and hook identity vs fallback dedupe**:
   - `machine/hook.sh:6-8` exits `0` without `WHEELCHAIR_SESSION_TOKEN`, else execs `hook-in.js`. `hook-in.js:8-19` reads `manifest.hook.payload` (`last-arg` or `stdin`) and spawns `hook-post.js` with `WHEELCHAIR_BRIDGE_STARTED_AT`.
   - `hook-post.js:26-66` runs `adapter.hookEvent(raw)` (`connectors/codex/machine.js:531`), stamps `origin` and `hook_timing`, emits Linux `logger` breadcrumb, and POSTs `/v1/agent/hooks`; on failure, spools `{ ...payloadItem, session }` to `spool/events/`.
   - `MachineService.hook()` (`machine/service.js:2893-3134`):
     - **Machine dedupe**: `isTurnSuppressed(current, event)` (`2927-2929`, `machine/lib/managed-turns.js:26-29`) drops late genuine hooks whose `turn-id` / `turn_id` is in `session.managed_turn.suppressed_turn_ids` (last 32, recorded by `managedRecover` at `332`).
     - **Active-turn correlation**: `correlateGenuineHook()` (`machine/service.js:3023`, `machine/lib/managed-turns.js:344-364`) calls `managedTurnMatchHook()` (`connectors/codex/managed-turn.js:316-330`); on match, sets `genuine_ended = true` and attaches `payload.generation`.
   - **Hub dedupe**: `event()` (`viewer/app/sessions.js:1144-1460`) deduplicates `delivery_id` via `thread.delivered_ids` (last 500, `1147-1149,1390-1392`), rejects stale `turn_end_seq <= target.min_turn_end_seq` (`1184`), and tracks `handled_managed_generations` (last 20, `1439-1441`) so delayed submit acks don't re-mark `turn_ended = false` (`876-881`).

## Path 2: Managed-turn enrollment, scanning gates, and root causes

```text
deliver() -> POST /v1/managed-turns/:name/submit -> managedSubmit()
   |-> managedTurnBaseline(): requires codex_thread_id, source_transcript, isCodexIdleReady(pane)
   |-> sets scan { boundary_offset, scan_offset: boundary_offset, status: 'scanning', reason: 'init' }
   |-> runSubmitLocked() -> paste + Enter -> session.turn_active = true
   |-> Hub: target.managed_turn_generation = generation, target.turn_ended = false (spinner ON)
   |
   v (5 s timer: hub.js:132 -> retryQueues: sessions.js:1775)
canRecover() [requires target.queue?.length, !held, live, ready, turn_ended === false, generation]
   |-> POST /v1/managed-turns/:name/recover -> managedRecover()
   |-> managedTurnScan() -> advanceManagedScan() -> processCodexRow()
   |-> idleTurnGraceMs (20 s) -> session.turn_active = false, mt.prepared_durable = true
   |-> Hub event({ recovered: true }) -> target.turn_ended = true (spinner OFF, thread.js:488)
```

1. **What leaves `scan_offset === boundary_offset` with `status: 'scanning'` and `reason: 'init'`**:
   - **Primary root cause (empty queue)**: `recoverManagedTurn()` is only called from `retryQueues()` (`viewer/app/sessions.js:1795`), and `canRecover()` (`viewer/app/sessions.js:765-776`) requires `target.queue?.length` (`774`). When a lead's queue is empty, `POST /v1/managed-turns/:name/recover` is **never called**, so `advanceManagedScan()` never runs, `scan_offset` stays equal to `boundary_offset` even as the rollout grows (`size > boundary_offset`), `status`/`reason` remain `'scanning'`/`'init'`, and `target.turn_ended` stays `false` (spinner never clears).
   - **Other pre-scan gates**: `canRecover()` also blocks on `held(target)`, `!target.ready`, `!target.live`, `frozen(hub, thread)`, or missing `managed_turn_generation`; `managedRecover()` returns `{ completion: null }` before `managedTurnScan()` if `session.status !== 'ready' || session.end_reason || session.compacting || session.prompt_open || session.status === 'switching'` (`machine/lib/managed-turns.js:260`); and `advanceManagedScan()` leaves `status`/`reason` untouched on `transientError` (`read_unavailable`, `connectors/codex/managed-turn.js:247-248`). Note: `advanceManagedScan()` never overwrites `'scanning'`/`'init'` on normal reads; it only writes `'declined'` or `'superseded'`.

2. **Rollout with `task_started`, `response_item` `message` (`role: 'user'`), no `event_msg` `user_message`, and `task_complete`**:
   - **Root cause in `processCodexRow()` (`connectors/codex/managed-turn.js:97-158`)**:
     - Line `98` drops all rows where `row.type !== 'event_msg'`, ignoring `response_item` `message` (`role: 'user'`).
     - Line `116` matches user text **only** on `p.type === 'item_completed' && turnId && p.item?.type === 'UserMessage'` (it ignores both `response_item` user messages and `event_msg` `user_message`, unlike `extractUserTexts()` in `connectors/codex/machine.js:197-209`).
     - Therefore `task_started` sets `matched_start = true`, the `response_item` user message is skipped (`matched_user = false`, `matched_turn_id = null`), and `task_complete` at `143` fails `turnId === scan.matched_turn_id && scan.matched_user`, leaving `managedTurnScan()` returning `{ outcome: 'pending', reason: 'no_match' }` forever. `managedTurnMatchHook()` (`316-330`) uses the same `processCodexRow()`, so a genuine hook for such a turn also fails matching and invalidates the managed turn as `'untracked_genuine_end'` (`machine/lib/managed-turns.js:362`).

3. **Hearth report (`wc-270b86cb6061-lead`)**:
   - 112 direct hooks then `notify` stopped; fallback recovered 18 turns (`turn_end_seq` 113–130, `02:43:13Z–02:43:43Z`); then `boundary/scan 7530993`, `size 7581035` (`+50,042` bytes unread), `status: 'scanning'`, `reason: 'init'`.
   - Observed evidence shows `notify` stopped firing (root cause of `notify` silence on the live CLI is not proven by this symptom) and fallback recovery stopped running after `turn_end_seq` 130 because `managedTurnScan` was never invoked for that turn (consistent with `target.queue` being empty or a `canRecover`/`managedRecover` gate blocking before `advanceManagedScan`).

## Existing fixtures, targeted regressions, and compatibility constraints

- **Existing tests/fixtures**:
  - `machine/test/codex-missed-turn-end.test.js` (rollout scanning, chunked/partial lines, `managedSubmit`, `managedRecover`, hook correlation, `suppressed_turn_ids`)
  - `viewer/test/app-codex-missed-turn-end.test.js` (hub `canRecover`, `recoverManagedTurn`, `deliver`, `managed_turn_guard`, `retryQueues`)
  - `machine/test/char-hook.test.js`, `machine/test/char-hook-suppression.test.js`, `machine/test/hook-timing-lookup.test.js`
- **Compatibility constraints**:
  - `connectors/contract.js` and `machine/test/name-guard.test.js` forbid `cli === 'codex'` outside `connectors/`.
  - `machine/hook.sh` must keep its path/args and bash 3.2 compatibility (`connectors/README.md:178-180`).
  - Older `codex-cli` versions without `hooks.json` / `--dangerously-bypass-hook-trust` must not break if flags or `hooks.json` are added.

## What I did not look at

- Live `codex` runtime execution of a `Stop` hook (only inspected installed `codex-cli 0.172.0` binary, `--help`, and `features list` read-only).
- Live Hearth state or rollout files for `wc-270b86cb6061-lead` (not present in local `sessions.json`).
- Non-Codex connectors (`claude`, `agy`, `kimi`, `pi`) and running any test suites.
