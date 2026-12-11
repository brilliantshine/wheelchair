# Map: Archive admission, blockers, partial outcomes and stop

Checked against: `9b23fcf70bb016b0705cba95164135b37b3fdf99` (origin/main; HEAD has only docs commits on top).
Files covered: `viewer/pages/thread.js`, `viewer/pages/projects.js`, `viewer/app/threads.js`, `viewer/app/lead-input.js`, `viewer/app/routes.js`, `viewer/app/chat.js`, `viewer/app/sessions.js`, `viewer/app/assistant-actions.js`, `viewer/app/hub.js`, `viewer/app/private-secrets.js`, `viewer/app/succession.js`, `viewer/app/planning.js`, `viewer/app/asides.js`, `viewer/app/thread-work.js`, `viewer/app/machine-client.js`, `machine/service.js`, `machine/lib/lead-input.js`, `machine/lib/commands.js`, `machine/lib/win.js`. Read by hand only; nothing was run.

```text
Archive (header | merged card) -> Confirm archive -> POST /threads/:id/archive (no body)
  -> hub.archive (thread lock) -> hub refusals (restart, import, command, secret, delivery)
  -> planning stop, succession cancel, last_status save   (side effects, before the machine call)
  -> POST machine /v1/archive (30 s)
       -> machine refusals (lead input, running command) -> retire restart attempts
       -> mark archiving -> stop drafts, asides, sessions -> worktrees -> uploads
  -> hub: pending / rebase kept / uploads failed -> un-archive + needs card
          otherwise archived = true, sessions not live
```

## Browser entry points

- **Header Archive**: shown when `!t.archived && !special(t)` (`viewer/pages/thread.js:1112`). It is not hidden for a handed-off thread or one with a handoff in progress. Two steps: `archiveAsk`, then Confirm → `doArchive` (`:1114`-`:1119`, `:1565`). The note is the fixed text "Stops its sessions and removes the worktree." (`:1117`), omitted for an unopened stub.
- **Merged card Archive**: same two steps with `mergedArchiveAsk` (`:4156`-`:4166`); hidden when the card is answered or retracted, or the thread is archived or frozen (`off`, `:3864`).
- Both call `doArchive`, which posts no body and has no in-flight flag: Confirm stays clickable until the request returns, so a double tap sends two requests. On error it shows `Archive failed: <message>` and nothing else (`:1566`-`:1567`).
- The thread list, Agents screen and sidebar have no archive control (no `/archive` post in `viewer/pages/*.js` apart from `thread.js`).
- **Project disconnect** (`viewer/pages/projects.js:847`-`:881`, route `viewer/app/routes.js:340`-`:357`): one confirmation lists "Stop and archive N active threads". It archives each active thread through the same `hub.archive` and refuses to remove the project if any fail (409, or 502 when all failures are offline). It has no per-thread reason except the error text.
- **Non-browser callers** of `hub.archive(id, by)`: assistant action (`viewer/app/assistant-actions.js:149`, `by: 'assistant'`), project lead and package coordinator `archive` (`viewer/app/wc.js:144`, `viewer/app/project-lead-actions.js:161`, `viewer/app/packages.js:561`), and `hub.archive` itself then calls `packages.memberEvent` (`viewer/app/hub.js:511`). They pass no confirmation. Whether the assistant asks the user first was not checked.

The page knows `data.queued` (`:4887`) but nothing about receipts, holds, commands, secrets or restarts, so it cannot name a blocker itself.

## Every blocker today, in the order it fires

Hub, `threads.archive` (`viewer/app/threads.js:695`). Each throws 409 and leaves things as they were unless noted.

| # | Blocker | Code | Needs |
|---|---|---|---|
| 1 | live restart pending | `:698` (`live-restart.js:38`) | restart finishes |
| 2 | assistant / project lead thread | `:699` | never archivable |
| 3 | unfinished import (`handoff_op` with no running op) | `:700` (`handoff.js:189`) | retry the import. `handed_off` is **not** checked |
| 4 | command `running`, or `starting` under 11 min | `:701`-`:704` | command stops / 11 min pass |
| 5 | private secret admission in `pre_dispatch`, `registering`, `waiting`, `cancelling` | `:705` (`private-secrets.js:13`, `:561`) | broker confirms closure |
| 6 | delivery guard: archive hold, unresolved receipt, buffered draft, unreleased completion hold | `:706`-`:711` (`lead-input.js:196`) | receipt settles / hold released |
| 7 | planning draft still stopping | `:719` (`planning.js:672`) | stop confirmed. Live planning sessions were already stopped by this call |
| 8 | lead succession with a decision already made | `succession.js:760`-`:765` | settles. Otherwise it is aborted and listed as `cancel_attempts` |
| 9 | package coordinator: a part still running, or closing summary missing | `:749`-`:758` | parts merged or archived. Runs after the hold is taken (legacy) and releases it on refusal |

Machine, `archive` (`machine/service.js:3870`):

| # | Blocker | Code | Result |
|---|---|---|---|
| M1 | lead input unsettled, managed turn in flight, protected submits | `:3873`-`:3884` | 409, before any change |
| M2 | restart attempt not retired | `:3885`-`:3892` | `{pending: true}`. The retire has already happened for the attempts that did retire |
| M3 | command running | `machine/lib/commands.js:124` | 409. Second guard, reached even when the hub card says not running (hub card `starting` older than 11 min, lost start reply) |
| M4 | planning draft not stopped | `:3901`-`:3905` | `{pending: true}` after `archivingThreads` and the screens were killed |
| M5 | session stop unconfirmed (tmux still has it, comparison launch starting) | `:3913`-`:3931`, `stop` `:3649`-`:3676` | `{pending: true}` |
| M6 | Windows bridge copy still syncing | `win.js:328` | `{pending: true}` |
| M7 | rebase in progress; commit, status or `worktree remove` failed | `:3932`-`:3980` | worktree kept, session kept as `archived_pending`, uploads left only for a rebase |
| M8 | uploads removal fails | `:3990`-`:4006` | `uploads_removed: false` |
| M9 | aside turn stop fails with a non-400 | `:3907`-`:3911` | throws: raw 5xx with `archivingThreads` set, cleaned in `finally` |

What the hub does with the outcome (`threads.js:777`-`:846`): `pending` and rebase and uploads-failed un-archive the thread (`archived = false`) and add a system `needs` card ("Archive again to retry"). Any other `kept` entry (commit failed, status failed, worktree remove failed) is **not** surfaced: the thread is archived, `thread.archive = result` holds the list, and no page reads `thread.archive` (searched `viewer/pages`, `chat.js`). On `pending` the hub does not mark its sessions not live, although the machine may have stopped some. On uploads-failed it does.

## Ownership and side effects that happen before a refusal

Hub steps 7, 8 and the `last_status` save run before the machine call (`:719`-`:734`). A machine refusal (M1, M3) or an unreachable machine therefore leaves planning stopped, a succession/gated restart marked `cancel_for = 'archive'`, and aside turn ids recorded; none is undone. Aside cleanup is the one that is tracked: leftovers go to `thread.pending_cancels` (`:785`) and are retried by `asides.sweepCancels` (`asides.js:486`), which does not skip archived threads.

## Queue and delivery state (why seven queued messages are not the count that blocks)

`data.queued` (`chat.js:502`) counts display entries only. The guard (#6) never counts them: it blocks on a `submit_id` receipt, a buffered draft, `_archive_input_hold`, or `active_completion_hold` / `legacy_completion_hold` / `active_turns` (`lead-input.js:100`-`:213`). Plain queued entries do not block. The reported thread's saved state was never inspected. The machine independently blocks on the same kinds of evidence (M1). Holds clear only by evidence (a settled receipt, a confirmed stop via `retireStoppedLegacyHold`, turn end). Queue entries stay in `thread.queues` after archive and retry stops (`sessions.js:3215`); take-back refuses (`:2109`).

## Rapid retries, timeouts, restarts

- **Double tap / retry.** `hub.archive` runs under `withCoordinatedThread` (`hub.js:461`), so requests on one thread, and a package member behind its coordinator, run one at a time. There is no `thread.archived` guard in `threads.archive`: a second request after success runs the whole flow again, calls the machine again and rewrites `archived_at`.
- **Machine mutex.** The machine's guards and retire step run before its per-thread lock, so two overlapping requests both pass them; cleanup itself is serialized by `withThreadLock` (`:3895`).
- **Timeout.** The hub gives the machine 30 s (`threads.js:742`, `:769`). `requestJson` destroys the request on timeout and rejects with a plain `Error('machine timeout')`, no status (`machine-client.js:49`-`:52`). The machine does not watch the socket, so by reading it finishes the archive anyway. The browser sees `Archive failed: machine timeout` while sessions, worktrees and uploads are already gone and the hub thread is still not archived. Not run; needs a test to confirm.
- **Machine offline.** The `/v1/status` probe fails silently (`threads.js:737`), so `machineProtectsArchive` is false and the hub takes its own `_archive_input_hold` (`lead-input.js:226`). The `/v1/archive` call then rejects with a plain connection error (no `status`), and the hold is only cleared for 4xx statuses (`threads.js:775`). By reading, the hold stays, `archiveBlockReason` then says "An archive cleanup is already in progress" (`lead-input.js:198`), and ordinary delivery stops (`sessions.js:1350`). I found no other place that clears it. `error.pre_cleanup` is read at `:775` but never set anywhere. The route turns the plain error into a 500 (`server.js:2230`), project disconnect into a 502 (`routes.js:353`).
- **Hub restart mid-archive.** Nothing on the hub marks an archive in progress except that legacy hold, which is persisted in the thread file (`PRIVATE_THREAD_FIELDS`, `lead-input.js:16`); nothing found clears it at start-up. The thread is never saved as archived until the end.
- **Machine restart mid-archive.** `archiving` and `archived` markers are persisted and loaded at start (`service.js:684`, `:951`). A leftover `archiving` marker refuses lead submits, uploads and commands for that thread with 409 "thread is archiving" until an archive finishes (its `finally` deletes it, `:4012`) or `reopen` clears it (`:5190`). No start-up sweep clears it.

## Commands and secrets

- **Commands.** `running` blocks on both sides; `starting` blocks only for 11 minutes on the hub (`COMMAND_STARTING_CUTOFF_MS`, `threads.js:3`). Cancel is `pressCommand` stop → machine `commands.cancel`, which marks `cancelling` and signals; the end is reported later. `press` refuses command, private-secret and post-verify cards once the thread is archived (`threads.js:1030`-`:1062`), so a `waiting` command card stays open after archive; start is refused by the machine for archiving/archived threads (`commands.js:84`). On success the hub flips `starting` cards to `declined` and retracts running post-verification (`threads.js:829`-`:832`). `sudo` cards are not checked by archive at all, and `pressSudo` has no archived check, so a waiting root request survives archive (I did not trace the root helper).
- **Private secrets.** The ACTIVE set includes `cancelling`, so pressing Decline does not release archive: it moves the admission to `cancelling` until the broker confirms (`private-secrets.js:545`, `:401`). After archive the 3 s reconcile loop skips the thread (`needsReconcile` returns false when archived, `:307`; `reconcileAdmission` stops at `:381`; notices stop at `:129`), and a card post is refused (`:475`). So archiving over an open admission would leave the broker request unclosed unless cleanup is added. The cancel call itself (`action: 'cancel'`, `:401`) exists and is the safe way to close it.

## Existing contracts that name the refusal (an explicit change is needed to admit confirmed archive)

- `viewer/app/API.md:44` (409 list), `:255` (legacy hub hold for machines without the protocol).
- `machine/API.md:19`: refuses with 409 "before mutating anything" if a command runs; `pending` response shape; `:55` `lead_input_protocol: 1`.
- `docs/guide/threads.md:164` (refused before stopping anything for restart, command, unsettled delivery), `:170` (package archive rules).
- `protocol/app/cards-lead.md:437` (a dispatched secret code blocks archive), `:462` (running or freshly starting command refuses archive).
- Tests that assert refusal and zero cleanup: `viewer/test/app-durable-lead-delivery.test.js:853`, `:1871`-`:1928`, `:3160`; `machine/test/commands.test.js:219`-`:233` ("without mutation"), `:250`; `machine/test/lead-input.test.js:386`, `:432`, `:1256`.
- Shared consumers of the result shape: `routes.js:351` (reads `pending`, `kept`), the `needs` cards at `threads.js:803`-`:827` ("Archive again to retry").

## Access preconditions vs. cleanup dependencies

- **Preconditions on reaching the thread** (route level): thread exists; not special; not mid-restart; an import is not half done. These say "you cannot touch this thread now". `handed_off` is not one of them.
- **Cleanup dependencies** (what archive needs to finish): machine reachable; sessions confirmed stopped; command process gone; secret broker closure; restart/planning attempts retired; git state allows a commit and removal; uploads removable; Windows copy synced; coordinator's parts done. Today both kinds throw the same 409 with no distinction in the API or the page.

## Reusable mechanisms and status

- **Status shown today.** The thread shows `archived` only after success (`thread.js:1029`). There is no "archiving" state. A partial outcome appears only as a system `needs` card (`addCard(..., { system: true })`) on an un-archived thread; the machine keeps `archived_pending` session records and the `archiving` marker. `thread.archive` (the machine result) is saved but not shown.
- **Already survives archived:** `pending_cancels` + `sweepCancels` (aside turns); succession and gated-restart reconcile (`sessions.js:3211` runs `succession.needsReconcile` before the archived check); `thread.kept_files`; machine `archived_pending` sessions and the later archive that removes them (`machine/API.md:19`).
- **Skips archived on purpose:** queue retry, post-verify cancel, private-secret reconcile, command expiry, planning work, `thread-work` buckets (`thread-work.js:22`, `:28`-`:63`). `planning.cancelWanted` treats an archived thread as "cancel" (`planning.js:333`).
- **Scheduler:** `thread-work.js` per-kind index drives the 3 s and 60 s hub ticks; a new cleanup kind would be a bucket there (`viewer/AGENTS.md:21`).
- **Mixed versions:** a machine without `lead_input_protocol: 1` makes the hub hold input itself; an older machine may also lack M1 and the markers.

## Tests, other areas

Browser: `viewer/test/app-merged.spec.js:14` stubs the route, so it would not see a new warning or status; header menu and archive in `app-thread-header-menu.spec.js`, `app-ui.spec.js`.

Not checked: the reported merged thread's saved state; connector completion paths; the root sudo helper; whether the assistant confirms with the user before `archive`; machine `stop` internals for every connector; UI design for a warning; package member edge cases beyond the coordinator guard; `handoff-ops` undo of an archived thread (`handoff-ops.js:163` sets `archived = false`).
