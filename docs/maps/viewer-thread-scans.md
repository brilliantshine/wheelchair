# Map: viewer thread-file reads, scans and writes

Checked against: `be105cff311f4e3129934264e79c6c69a27b378f` (origin/main and worktree HEAD).
Files covered: `viewer/app/{state,hub,thread-work,polling,threads,sessions,cards,peers,routes,settings,harnesses,usage,usage-poll,packages,project-lead,project-lead-actions,consultation,balancer,succession-policy,boards,handoff,auto-merge,auto-update,live-restart,quiet,follow-through,private-secrets,chat,assistant,assistant-actions,lead-input,lead-recovery,session-briefs}.js`, `viewer/pages/settings.js`, `viewer/test/{app-polling-index,app-thread-work}.test.js`.
Companion: [viewer polling and thread persistence](viewer-polling-index.md) (route projections; its `state.js` line numbers pre-date `pollingIndex`, use this map for State).

## The three ways to get a thread

```text
hub.allThreads()   -> readdir + stat every file -> parse every miss    (full records, archived too)
hub.pollingThreads() -> readdir + stat every file -> compact projection (cached by file identity)
hub.thread(id) / withThread(id,...) -> read + parse ONE file, no cache  (mutable copy, for read-modify-write)
hub.threadSnapshot(id) -> one file via the full cache                   (frozen, shared)
```

- `State.allThreads()` joins one coalesced "full" flight (`viewer/app/state.js:731`, `_batch` at `:248`). Each scan lists `threads/`, then calls `cachedThread(file, {scan:true})` for every `.json` with 8 reads at a time (`:733-745`, `:307`, `:206`).
- `cachedThread` stats the file, returns the cached frozen record if device/inode/size/mtime/ctime match and the file settled more than 2 s ago, otherwise reads and parses the whole body (`:642-720`). On a scan it admits the record only if the cache has room (`:689`). Cache is 64 entries / 32 MiB (`:172`); scan admissions are "cold" and cannot evict hot entries.
- `pollingThreads()` uses a separate `pollingIndex` keyed by file; a hit costs one `stat` and no read (`:755-790`, `:747`). A miss loads the full record with `admit:false` and projects it (`viewer/app/polling.js:7`).
- `State.thread(id)` is `_readThreadJson` + `normalizeThread`: always a fresh disk read and full `JSON.parse`, never the cache (`:490`, `:207`). `Hub.thread` wraps it (`viewer/app/hub.js:224`); there are about 166 `hub.thread(`/`state.thread(` calls in `viewer/app`.
- `Hub.withThread(id, op)` is only an in-memory promise-chain lock per id (`hub.js:232`); it reads nothing.

## A save

```text
hub.save(thread) / updateThread -> per-file queue -> (save only) re-read previous file
   -> settings lock -> derive package/notice changes, compact session briefs
   -> JSON.stringify(thread, null, 2) -> temp file -> rename
   -> JSON.parse(payload) again, freeze -> cache + pollingIndex update (builds projection)
   -> afterThreadWrite: threadWork.apply, notice index, chatCache.invalidate, consultation, packages
```

`State.save` (`state.js:496`) reads the previous file in full first (`:499`); `updateThread` (`:527`) reads once. Both rewrite the whole file with two-space indentation (`json()` at `:21`), re-parse the payload (`:516`, `:546`) and publish a polling projection that runs `status`/`agents` code (`:235`, `polling.js:21-31`). Every hook event takes this path: `Hub.event` -> `withThread` -> `sessions.event`, which starts with `hub.thread(payload.thread_id)` (`hub.js:348`, `sessions.js:1886`) and appends steps/turns, so each tool step is a full read plus a full rewrite of that thread.

## Indexes that already exist

- `ThreadWork` (`viewer/app/thread-work.js:33`): id sets per kind in `WORK_PREDICATES` (`:23-33`): `aside_pump`, `aside_cancel`, `private_secret`, `queue_retry`, `quiet_check`, `follow_through`, `live_restart`, `post_verify_cancel`, `non_archived`. Seeded at startup from the session-brief sweep (`hub.js:105-120`, sweep at `:111`), updated from `afterThreadWrite`/`afterThreadDelete` (`hub.js:58-69`). `candidateIds` falls back to `hub.allThreads()` only if never seeded (`thread-work.js:140`). Callers with `hub.threadWork && hub.initialized !== false` take the index; their `allThreads` branch is the pre-seed fallback. External file edits do not update it.
- `NoticeIndex` (assistant notices) and `chatCache` (`hub.js:50-51`).
- There is **no session-name -> thread index** and no id -> summary index. `threadBySession` scans (`viewer/app/threads.js:144`).

## Timers (all in `Hub.init`, `hub.js:163-177`)

| Timer | Period | Work | Scans |
|---|---|---|---|
| `asideTimer` | 2 s | `threadWork.ids(...)` | none (index) |
| `pollTimer` | 10 s | `sessions.pollDead` | index candidates (`sessions.js:2683-2692`); reads via `threadSnapshot` |
| `queueRetryTimer` | 5 s | `retryQueues`, `quiet.checkQuiet`, `follow-through.check` | index candidates |
| `waitTimer` | 60 s | `pollWaiting`, `expireCommands`, `pollMerged`, `packages.reconcileAll`, `retryWaiting`, `releaseLimits`, `flushPending` | **all `allThreads()`**, see below |
| `privateSecretTimer` | 3 s | `private-secrets.reconcileAll` | index candidates (`private-secrets.js:573`) |
| `usageTimer` | 60 s | `usage-poll.pollIdle` | `allThreads` x2 per probed account |
| `transcriptTimer`, `updateTimer` | 60 s / 1 h | transcripts, update check | none (update `flushPending` calls `activeTurns` only when an update is pending) |

`waitTimer` entries (each runs on the same tick; `_batch` shares one scan only for calls that begin in the same microtask, later ones queue a second scan):

- `threads.pollWaiting` (`threads.js:1327`): `allThreads()` then, for **every** thread including archived, `withThread` + `hub.thread(id)` (an uncached full read). Only a stub with `depends_on_parent`, not ready, not archived, no sessions, with a parent needs anything. The summary already carries `archived`, `depends_on_parent`, `ready`, `sessions.length`, `parent`.
- `sessions.releaseLimits` (`sessions.js:2837`): the same shape: every thread, `hub.thread(id)` for each, then acts only for a live session with `limited_until <= now`.
- `hub.expireCommands` (`hub.js:524`): returns early when expiry is 0; otherwise `allThreads()` and reads cards to find expired commands. Needs non-archived only.
- `threads.pollMerged` (`threads.js:1285`, `:1304`): two `allThreads()` scans, one for completion watchers (`!special && (!archived || package_of)`), one for package coordinators.
- `packages.reconcileAll` (`packages.js:478`): one `allThreads()`; selects coordinators with `package`, `_package_reconcile.pending` or `finished_at`.
- `sessions.retryWaiting` (`sessions.js:2776`): one `allThreads()` to find live sessions with `status === 'waiting'`. Also called after every reading event (`hub.js:348`), after each recorded usage probe (`usage-poll.js:48`) and at startup.

## `thread.sent` and `thread.sessions` size

Sent history is already capped in the record: three append paths trim `thread.sent` to the newest 500 and spill the older entries to `threads/<id>.sent.jsonl` with `sent_spilled = true` (`sessions.js:1691-1693`, `lead-input.js:638-641`, `lead-recovery.js:419-422`; writer `state.js:460`, reader `:469`). Pushes in `follow-through.js:431` and `lead-recovery.js:375` have no trim of their own. The cap is by count, not bytes.

Sessions are never removed from `thread.sessions`. Per session, `steps` keep up to 30 finished public + 30 finished hidden + up to 50 running (`sessions.js:63-69`, `:154`), `turns` keep 20 (`:85`), `queue`, `command`, `brief`/`brief_ref` stay. `sessionBriefs.compactThreadSessions` moves `brief`/`pending_start` out for non-recoverable sessions on each save (`session-briefs.js:77`).

## Measured on this machine (aggregates only, read-only)

423 thread files, 101,121,995 bytes; 359 are archived and hold 89.6 MB of that. Largest files 7.7, 3.2, 3.0 MB; median 59 KB. By top-level key: `sessions` 36.6 MB (6,410 sessions; session `steps` 21.5 MB across 77,953 steps, step `label` 4.4 MB, `key` 2.9 MB, `id` 2.9 MB), `sent` 20.0 MB (10,141 entries, mean 2.0 KB, none at the 500 cap), `cards` 19.8 MB, `delivered_ids` 3.9 MB, `queues` 2.1 MB. So the full cache (32 MiB) can hold about a third of the data; a scan re-reads most of the rest.

## Wrong or surprising

- `settings.describe` is not polled every 5 s. `viewer/pages/settings.js:3985` polls `GET /settings/revision` (no thread read, `routes.js:552`) every 5 s; `GET /settings` (and therefore `describe`, `allThreads` at `settings.js:687`) runs on first load and when the settings revision changes (`settings.js:574` bumps it on every settings write) (`pages/settings.js:199-215`). Settings writes still pay a scan on the next poll.
- `/harnesses?fresh=1` is polled every 5 s while the selected machine is unreachable (`pages/settings.js:3091`, `:3106`) and each answer runs `harnesses.describe` -> `allThreads` (`harnesses.js:15`). `/usage` is polled every 30 s while the providers or usage section is open (`pages/settings.js:2263`) and runs `usage.summary` -> `allThreads` (`usage.js:538`).
- Several callers scan only to find one id: `cards.js:888`, `peers.js:19`, `assistant-actions.js:15`, `routes.js:1097`; they could use `hub.threadSnapshot`.

## Not checked

Cost of `freezeSnapshot`/`normalizeThread`; real call frequency of session requests per minute in production; machine-side hook rates; the remaining `hub.thread(` call sites beyond `pollWaiting`/`releaseLimits`; whether OS page cache hides some of the read bytes.
