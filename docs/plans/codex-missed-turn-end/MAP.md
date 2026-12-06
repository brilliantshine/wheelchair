# Map: Codex missed turn-end reconciliation

Every pointer below was checked against worktree `HEAD` (`docs/maps/session-submit-turns.md` predates current `machine/service.js` and `viewer/app/sessions.js`; `docs/plans/lead-silent-stops/PLAN.md` and `8e5b112cc:docs/plans/lead-silent-stops/PLAN.md` were read as history only).

## End-to-end flow

```text
app submit or terminal Enter -> hub turn_ended = false, machine turn_active = true (seq N)
   |
   +--> genuine hook arrives -> hook.sh -> hook() -> onTurnEnded()
   |       |-> binds codex_thread_id + source_transcript on turn 1 ([wc:role])
   |       |-> flushes steps + usage, turn_active = false, turn_end_seq = N+1
   |       +-> hub event() -> turn_ended = true -> deliver() sends queue[0]
   |
   +--> hook absent (turn 2+, rollout already bound)
           |-> reviewer/verifier deliverReport() saves result -> lead.queue [R1, R2]
           |-> machine pollReadiness() skips Codex (no idleTurnState)
           |-> turn_active stays true, turn_ended stays false, retryQueues() stays blocked
```

1. **Delivery and active turn**: `deliver()` sends `target.queue[0]` with `submit_id` to `POST /v1/sessions/:name/submit`, shifts the entry on 2xx, sets `target.turn_ended = false`, and saves (`viewer/app/sessions.js:683-736`). `MachineService.submit()` pastes into tmux, sends Enter, and sets `session.turn_active = true` (`machine/service.js:1740-1745`).
2. **Saved reviewer/verifier results**: When a child finishes, `deliverReport()` adds a `result` card, marks the child `finished = true`, and calls `enqueue()` to push `[wc:from <child>] result: ...` onto `lead.queue` (`viewer/app/sessions.js:574-622,639-654`). `event()` saves the thread and calls `deliver()` (`viewer/app/sessions.js:985,996`).
3. **Why the queue stalls**: `canDeliver()` requires `target.turn_ended` unless `midTurn === true` (`viewer/app/sessions.js:668-670`), and `retryQueues()` polls every 5 s using `canDeliver()` (`viewer/app/hub.js:131`, `viewer/app/sessions.js:1286-1299`). Only `sendNow()` for `source === 'user'` passes `midTurn: true` (`viewer/app/sessions.js:766-787`). When Codex never runs `notify` (`connectors/codex/machine.js:202`), nothing enters `spool/events` or `hook()`, so `turn_active` stays `true` (e.g. `seq 38`) and `turn_ended` stays `false` while `[R1, R2]` wait in `lead.queue`.

## Generation and turn-identity evidence and gaps

- **App submission vs. browser terminal inputs**:
  - App `submit()` (`machine/service.js:1740-1745`) takes the non-verified branch for Codex (no `submitBaseline`/`submitCheck`), so it sets `turn_active = true` without recording `turn_transcript_offset` or a rollout `turn_id`.
  - Browser terminal `Enter`/`C-m` (`POST /wheelchair/api/sessions/:name/keys`, `viewer/app/routes.js:1275-1304`) sets `target.turn_ended = false` at the hub (`routes.js:1293-1299`), then calls `MachineService.raw()` (`machine/service.js:1782-1797`). Because Codex lacks `idleTurnState` and `submitBaseline`, `raw()` does **not** set `session.turn_active = true` (`service.js:1787-1795`). Direct `tmux attach` typing bypasses both hub and machine.
- **Bound rollout first-turn limitation**:
  - `onTurnEnded()` binds `session.codex_thread_id` and `session.source_transcript` only when the first `turn-ended` hook arrives with `first.startsWith('[wc:role]') && threadId` (`connectors/codex/machine.js:181-190`). `findTranscript()` requires `session.codex_thread_id` (`connectors/codex/machine.js:236`), and hook-driven connectors cannot export `bindTranscript` (`connectors/contract.js:37`). Turn 1 has no bound rollout; all subsequent turns after turn 1 have `session.source_transcript`.
- **Newer active turns**:
  - Codex rollouts record `event_msg` rows with `payload.type` in `['task_started', 'task_complete', 'turn_aborted']` and `payload.turn_id` (`connectors/codex/machine.js:138-141`, `connectors/codex/hub.js:48`).
  - A `task_started` without a matching `task_complete` or `turn_aborted` for its `turn_id` proves a turn is still active even if the pane briefly looks idle. Conversely, a latest `task_started` matched by `task_complete` (or `turn_aborted`) with the same `turn_id` proves that turn finished.
- **Late genuine hooks**:
  - `connectors/agy/machine.js:309-314` suppresses a late genuine hook only via an in-memory `syntheticEndedSize` map and only while `session.turn_active === false`. That fails if a newer turn has already started (`turn_active === true`, e.g. from delivering `R1`) or after a machine restart.
  - Codex `agent-turn-complete` notify payloads and rollout `task_complete` rows both carry the provider `turn_id` (`turn-id` / `payload.turn_id`). Persisting reconciled `turn_id`s on the machine session record lets `onTurnEnded()` return `{ ignored: true }` for a late genuine hook with the same `turn-id` even across newer turns and restarts.
  - Note: `hook()` increments `current.turn_end_seq` before calling `onTurnEnded()` (`machine/service.js:2180-2185`), though it does not persist or emit when `onTurnEnded()` returns `{ ignored: true }`.
- **Duplicate/retry paths and restart**:
  - Hub `next.submit_id` is persisted on the queue entry until `deliver()` shifts it (`viewer/app/sessions.js:697,717`); machine `acceptedSubmits` is an in-memory `Map` of 20 IDs (`machine/service.js:1704,1714-1720`).
  - Machine `emitEvent()` spools to `spool/events` with a UUID `delivery_id` before `drainSpool('events')` (`machine/service.js:1352-1355,2071`), and hub `event()` deduplicates by `thread.delivered_ids` (`viewer/app/sessions.js:836-839,970-972`).
  - Hub `event()` compares `payload.turn_id <= target.last_turn_id` (`viewer/app/sessions.js:860-863`), which assumes integer IDs (like Pi). Synthetic Codex `turn-ended` events must not put a string `turn_id` in top-level `payload.turn_id`.
  - On machine restart, `init()` loads `sessions.json` (`machine/service.js:529`), preserving `turn_active`, `codex_thread_id`, `source_transcript`, and `turn_end_seq`, then runs `recoverFromTmux()`, `prepareOfflineHooks()`, and `drainSpool('events')` (`machine/service.js:534,547,3256`).
- **Queue entry identity and FIFO delivery**:
  - `enqueue()` assigns `id: crypto.randomUUID()` and `at` (`viewer/app/sessions.js:644`). Each `turn-ended` event triggers `deliver()`, which sends only `target.queue[0]` (`viewer/app/sessions.js:683-736,996`) and flips `turn_ended = false`. Two queued reports `[R1, R2]` therefore deliver one per completed turn in queue order.
- **Hub and machine state reconciliation**:
  - `pollReadiness()` runs every 2 s (`machine/service.js:550,1520-1535`), gating `idleTurnState` on `s.status === 'ready' && !s.compacting && !s.prompt_open && !s.end_reason && !this.submitting?.has(s.name) && s.turn_active` and requiring continuous `idle-finished` for `idleTurnGraceMs` (default `20_000` ms, `machine/service.js:348,1531`) before calling `this.hook(s.name, check.event)`.
  - `min_turn_end_seq` (`viewer/app/sessions.js:702,857`) only protects `sendNow()` (`midTurn`) from stale turn ends; if the machine emits a reconciled `turn-ended` (`turn_end_seq = 39 > min_turn_end_seq`), hub `event()` sets `turn_ended = true` and delivers `queue[0]`.
  - If a browser-terminal Enter set `hub.turn_ended = false` while `machine.turn_active` was `false` (or `turn_active` was lost), `pollReadiness()` would not call `idleTurnState` unless `raw()` sets `turn_active = true` (requiring `submitBaseline` + `idleTurnState`) or reconciliation also checks bound idle sessions.

## Existing Antigravity fallback and shared boundaries

- **Antigravity fallback**: `connectors/agy/machine.js:272-294` implements `idleTurnState(session, pane)`, checking pane idle footer/empty box (`274-276`) and transcript bytes after `turn_transcript_offset` (`277-293`), returning `{ state: 'idle-finished', event }` or `{ state: 'busy' }` or `{ state: 'unknown' }`.
- **Shared boundaries to preserve**:
  - `connectors/contract.js:24-29` validates `idleTurnState` as an independent optional machine member (while `submitBaseline`/`submitCheck` must appear together).
  - `machine/test/name-guard.test.js` forbids `cli === 'codex'` checks outside `connectors/` (`connectors/README.md:44-46`).
  - `machine/service.js:1524-1535` (`pollReadiness`), `connectors/agy/machine.js`, `connectors/kimi/machine.js` (`turnPoller`), and `viewer/app/sessions.js` (`deliver`, `deliverReport`, `min_turn_end_seq`, `delivered_ids`) are shared across connectors and must remain unchanged for other providers.

## Minimal safe scope and incident coverage

- **Minimal safe scope**:
  1. Add `idleTurnState(session, pane)` in `connectors/codex/machine.js`: require bound `session.codex_thread_id` and `session.source_transcript`, idle Codex pane (`readyText` / not working), and a bound rollout whose latest `task_started` has a matching `task_complete` (or `turn_aborted`) for a `turn_id` not yet reconciled. Return `{ state: 'busy' }` whenever `task_started` is open.
  2. Persist reconciled `turn_id`s on `session` so `onTurnEnded()` ignores late genuine `agent-turn-complete` hooks for that `turn_id` even after newer turns start or across machine restart, and keep Codex `turn_id` out of top-level `payload.turn_id`.
  3. Preserve `raw()` / `submitBaseline` or handle `turn_active` consistency if browser-terminal inputs are in scope.
- **Concrete incident (`bb4dfa1a4674`, Dec 6 UTC) coverage**: **Covered.** The rollout was already bound at `08:03:46`, `machine` had `turn_active: true` (`seq 38`), `hub` had `turn_ended: false`, `task_complete` rows with distinct start+end turn IDs were written at `08:06:02.628`..`08:46:54.149`, and two reports saved at `08:08:28.296` and `08:10:10.350` sat in `lead.queue`. Reconciling the missed turn end emits `turn-ended` -> delivers report 1 -> after report 1's turn completes, delivers report 2 in queue order.

## Test seams for an end-to-end two queued results regression

- **Machine-only `pollReadiness()` + `idleTurnState` seam**: `machine/test/agy-submit-recovery.test.js:11-20,73-96` instantiates `MachineService` with `idleTurnGraceMs: 0`, fake `pane()`/`tmux()`, and real temp rollout/transcript files.
- **Hub-only two-result delivery seam**: `viewer/test/app-hub.test.js:1138-1171` uses `setup()`, `startVerifier`, `event(..., 'turn-ended')`, and `c.machine.sessions.get(lead.name).submits` (using fake machine `viewer/test/helpers/app-machine.js`).
- **Real `MachineService` + `Hub` wiring seam**: `viewer/test/app-lessons.test.js`, `viewer/test/app-uploads-archive.test.js`, and `viewer/test/multi-repo-projects.test.js` wire a real `MachineService` to `startServer`/`Hub` in-process, allowing an end-to-end regression where a bound Codex lead misses its hook, two reviewer results are saved to `lead.queue`, `pollReadiness()` reconciles the completed rollout turn, `R1` delivers once, and `R2` delivers only after `R1`'s turn completes.

## What I did not look at

- Live `codex` CLI binary output, pane working/spinner strings during an active Codex turn, or why `codex` omitted `notify` in the Dec 6 incident.
- `connectors/claude/machine.js` and `connectors/pi/machine.js` beyond confirming they have no `idleTurnState`.
- `viewer/pages/thread.js` or `viewer/pages/term-view.js` UI behavior beyond the `POST /keys` call site.
