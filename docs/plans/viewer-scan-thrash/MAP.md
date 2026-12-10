# Viewer scan thrash: map

Checked against `be105cff311f4e3129934264e79c6c69a27b378f` (origin/main). Detail and line references for storage are in [viewer-thread-scans](../../maps/viewer-thread-scans.md); read that first. Route projections are in [viewer-polling-index](../../maps/viewer-polling-index.md) (partly stale, see its header).

## What happens

```text
hook event / session request / page poll / 60 s timers
   -> allThreads()  : readdir + stat of every thread file; re-read + JSON.parse of every file
                      not in the 64-entry / 32 MiB cache (scan cannot evict hot entries)
   -> or hub.thread(id): uncached full read + parse of one file
   -> save: re-read file, JSON.stringify(…, null, 2), rename, re-parse, rebuild polling projection
```

On this machine the data is 423 files / 101 MB, 359 of them archived (89.6 MB). The cache covers about a third, so each full scan re-reads most of the files. Archived threads are 89% of the bytes but almost nothing in the code needs them.

## Causes, in order of weight (all confirmed in code; production rates not measured)

1. **Per-request scans for a name lookup.** `threadBySession` (`viewer/app/threads.js:144`) calls `allThreads()` and `.some()` over every thread's sessions. Callers: `Hub.sessionRequest` (`hub.js:350`, every `wc.js`/`card.js`-style session call), `routes.js:943` (board POST), `routes.js:1368` (`/sessions/<n>/brief`), `routes.js:1389` (`/sessions/<n>/keys`), `sessions.js:2389` (`sessionRequest`). No name->thread index exists.
2. **The 60 s `waitTimer`** (`hub.js:172`) fires seven jobs at once; five of them scan (see table). Two of them, `pollWaiting` (`threads.js:1327`) and `releaseLimits` (`sessions.js:2837`), then call `hub.thread(id)` on **every** thread including archived ones: two uncached full reads of the whole 100 MB store per minute (about 3.3 MB/s of the observed reads, plus parse CPU). The scan result they already hold has every field they test.
3. **Full-file read-modify-write on each hook event.** `Hub.event` -> `sessions.event` reads the thread with `hub.thread` (`sessions.js:1886`) and saves it whole (`state.js:496-527`). Writes include a second `JSON.parse` and a polling-projection rebuild (`state.js:516`, `:235`). Observed 1.1 MB/s of writes fits many events times a 100 KB-7 MB file.
4. **Large records.** `thread.sessions` 36.6 MB (`steps` 21.5 MB: 77,953 steps; sessions are never pruned from a thread), `sent` 20 MB, `cards` 19.8 MB, `delivered_ids` 3.9 MB. JSON is written pretty-printed (`state.js:21`).
5. **Cache cannot hold the store.** Scans admit only cold entries when there is room (`state.js:689`); `_pollingFile` reads with `admit:false` (`:767`). With 101 MB over a 32 MiB cache the scan path is nearly all misses.

## Findings that differ from the brief

- `thread.sent` is already capped at 500 entries with spill to `<id>.sent.jsonl` (`sessions.js:1691`, `lead-input.js:638`, `lead-recovery.js:419`; `state.js:460`). Here no thread reaches 500 (10,141 entries total, mean 2 KB). A 5 MB `sent` in production would mean entries are much larger than 2 KB; the cap is by count only. Two pushes (`follow-through.js:431`, `lead-recovery.js:375`) do not trim by themselves.
- `settings.describe` is not polled every 5 s; the page polls the cheap `/settings/revision` every 5 s and refetches `/settings` only on a revision change or first load (`viewer/pages/settings.js:3985`, `:199-215`, `routes.js:552`). Settings writes bump the revision (`settings.js:574`).
- `usage-poll.js` runs `allThreads` twice per probe, but a probe per account is attempted at most every 9 minutes (`usage-poll.js:7`, `:21`), so it is minor.

## Every `allThreads()` caller in `viewer/app/` (excluding tests)

"Archived?" = whether the site uses archived threads. Narrower source: **PT** `pollingThreads` (compact, cached, has `archived`, `sessions` names/live/role, `project`, `machine`, `package_of`, flags; no cards/queues/account fields), **TW** `threadWork` bucket, **IDX** a new name/id index, **ID** `threadSnapshot(id)` for a known id.

Hot paths (per request, per call or per poll):

| Site | Trigger | Archived? | Narrower source |
|---|---|---|---|
| `threads.js:145` `threadBySession` | every session request, `/sessions/<n>/brief`, `/keys`, board POST | yes (a session name can live in an archived thread, e.g. brief view) | **IDX name->thread id**, then `threadSnapshot` |
| `cards.js:511` cross-thread message | each message card to another lead | no (needs live lead) | IDX name->id |
| `cards.js:38` `permitContext` | each permit card | needs `multi_repo` + machine of others | PT |
| `cards.js:814` `sudoOutcome` | each sudo outcome from the machine | probably not | needs `sudo_index` (private, absent from PT): add id index of `sudo_index` request ids, or a TW bucket |
| `cards.js:888` `commandOutcome` | each command outcome | n/a: lookup by id | ID |
| `peers.js:19` `reachTarget` | each reach request | n/a: lookup by id | ID |
| `peers.js:47` `listLeads` | `wc.js session leads` | no unless `allProjects` | PT (has sessions, project, links?) |
| `assistant-actions.js:10`, `:15` | each assistant action | no | TW/IDX for the assistant thread; ID for `:15` |
| `project-lead-actions.js:48`, `consultation.js:43` | each project-lead / consult action | no | IDX name->thread, or PT filtered `project_lead` |
| `consultation.js:68`, `:100` | consult flow | no | PT |
| `packages.js:544` (`dispatch` at 544), `:607`, `:624`, `:180` | package actions | `:180` and `:262` need members, which can be archived | IDs from `coordinator.package.items` via ID |
| `routes.js:1097` | project-switch status | n/a: lookup by id | ID |
| `harnesses.js:15` `describe` | `GET /harnesses` (page: every 5 s while machine unreachable; onboarding) | no | PT (live sessions' `provider`/`cli` need check: not in PT today) |
| `usage.js:538` `summary` | `GET /usage` (30 s while Providers/Usage open); also `chooseSwitch`/`balancer` | no | PT plus `session.account`, or a live-sessions-per-account counter |
| `settings.js:687` `describe` | first load and each settings revision change | no | same live-sessions-per-account/template counter |
| `balancer.js:115`, `:133`, `:166`, `succession-policy.js:51` | per agent placement/switch/successor | no | same live-sessions-per-account counter |
| `boards.js:131` `moveItems` | board drag/move (`wc.js board place`) | by id | ID per move (`moves.length <= 100`) |
| `chat.js:358` `gatherDependencies` | chat view, only when the notice index is not usable | n/a | NoticeIndex exists; fallback only |
| `routes.js:965` `listThreads(lean=false)` | `GET /threads` unqualified (assistant/page) | yes | PT when lean; full for the non-lean form |
| `routes.js:176`, `:330`, `:387`, `:510` | project removal / project paths / folder setting change | `:387` no, `:330` yes | PT (`project`, `machine`, `project_lead`, `multi_repo`, `sessions` are present or addable) |
| `assistant.js:34` | assistant toggle | no | TW/PT (`assistant` flag) |
| `project-lead.js:114`, `:370`, `:399` | project-lead open, toggle, machine seen | no | PT; `:399` is per machine-seen (check rate) |
| `handoff.js:278` `exportThread` | one-off export | package links | ID per link |
| `threads.js:651` `archive` | one-off archive | members | ID per package item |

Timers and startup (every 60 s unless noted):

| Site | Trigger | Archived? | Narrower source |
|---|---|---|---|
| `threads.js:1328` `pollWaiting` (+ `hub.thread` each) | `waitTimer` 60 s, startup | no (`!archived` tested) | **new TW bucket `depends_on_parent`** (stub, not ready, no sessions) or PT filter then ID |
| `sessions.js:2838` `releaseLimits` (+ `hub.thread` each) | `waitTimer` 60 s | no (target must be live) | **new TW bucket `limited_live`** (live session with `limited_until`) or PT filter `non_archived` then ID |
| `sessions.js:2777` `retryWaiting` | `waitTimer`, each reading event, usage probe, startup | no | **TW bucket `waiting_session`** (live, `status==='waiting'`); it keeps planning check via the same record |
| `threads.js:1286` and `:1304` `pollMerged` | `waitTimer`, startup, merge triggers | `package_of` archived members | **TW bucket** for `completion.watchers/pending` and coordinator-with-repository |
| `packages.js:478` `reconcileAll` | `waitTimer`, startup | no (non-archived coordinators) | **TW bucket** `package_reconcile` (`_package_reconcile.pending` or `package.finished_at`); startup may stay a full scan |
| `hub.js:528` `expireCommands` | `waitTimer`, startup | no | **TW bucket** `open_command_card` (needs card kind check) or `non_archived` bucket plus snapshot |
| `auto-update.js:8` `activeTurns` | only when an update is pending (`flushPending`) and update checks | no | PT/`non_archived` bucket |
| `usage-poll.js:44`, `:53` | `usageTimer` 60 s, once per account per 9 min | no (live check) | live-sessions-per-account counter; minor |
| `hub.js:128`, `:139`, `:154`, `:285`/`:292` | startup only; `saveWithLeadName` at thread creation | `:285` all (names unique across all) | startup: acceptable; `:285` PT (`lead_name`) |
| `auto-merge.js:195` | startup only | no | TW/PT (`auto_merge_attempts`) |
| `handoff.js:374` `sweepFiles` | startup only | frozen flags | ID per handoff file |
| `live-restart.js:1666`, `:1675`; `quiet.js:45`; `follow-through.js:461`; `private-secrets.js:573`; `sessions.js:2683`, `:2692`, `:3024`; `thread-work.js:142` | fallback branches used only before `ThreadWork` is seeded | n/a | already indexed |
| `sessions.js:3003` `reconcileStartup` | startup only | skips archived | acceptable |

Already narrow (use `pollingThreads`, not counted): `views.js:213`, `agents.js:190`, `boards.js:55`, `routes.js:965` (lean).

Total `allThreads()` call sites in `viewer/app` (non-test): 68 including `State` and the `Hub` wrapper; 7 are startup-only, 9 are `ThreadWork`/fallback branches.

## `thread.sent` and `thread.sessions`

`sent` entries: `{to, text, visible_text?, source, at, queue_id?, submit_id?, follow_id?, private?, account?, style_version?, transcript_record?, receipt_binding?, private_secret_notice?}`, written by `sessions.js:1677` (deliver), `lead-input.js:613` (receipt-confirmed lead input), `lead-recovery.js:375` (`markSubmittedSent`) and `follow-through.js:431`; spill by `state.js:460`. Readers:

- Dedup/delivery: `lead-input.js:558-560` (a submit id may be in the spill; checks `sent_spilled`), `lead-recovery.js:372-415` (finds by `submit_id`), `cards.js:616-619` (chat-vs-card tracking), `cards.js:187`, `:220` (approval time from sent).
- Chat history UI: `chat.js:464-467` (public sent), `chat-sent.js:17-54` (merges spill with `thread.sent`, cached by spill file stat), `history.js:40-46`, `handoff.js:114-115`, `:214`, `compact.js:192` (drops `sent` from compact threads), `follow-through-publication.js:171`, `assistant-notices.js:112`.
- `polling.js:7` omits `sent`, so the polling projection never needs it.

Old entries matter for: submit-id dedup (reads the spill file), decision timestamps in `history.js`, and chat history. The newest 500 stay in the record; nothing needs the old ones on the hot path except those spill readers.

`sessions` entries are objects with `name, role, live, status, queue, steps, step_counts, turns, switches, command, brief_ref, account, worktree, token, cli_session_id…`. They grow because sessions are appended per agent started and never deleted from the thread (ended ones are marked `live:false`, `ended_at`). `steps`/`turns` are bounded per session (`sessions.js:63-69`, `:85`), but a thread with many sessions multiplies them. Briefs are moved out by `compactThreadSessions` (`session-briefs.js:77`). The polling projection already shrinks non-live sessions to six fields (`polling.js:13-15`).

## Earlier plans

- `docs/plans/viewer-polling-index/` (done 2026-12-07): added `pollingThreads()`/`pollingThread()` with a per-file `pollingIndex` and compact projection, a coalesced `_batch` flight, an 8-read gate and 4-update gate, a bounded full cache (64/32 MiB), and moved `/threads?view=list`, `/agents`, `/features`, `/boards`, `/assistant`, `/project-lead` to it. It left every other `allThreads()` caller alone (the 60 s timers, `threadBySession`, usage/settings/harnesses, balancer) and left `hub.thread(id)` uncached. See its `COMPLETION.md`.
- `docs/plans/idle-usage-polling/` (done 2026-11-16): added `usage-poll.js` and `POST /v1/usage` so idle accounts get probed every 9 min; it added two `allThreads()` calls per probe and no thread indexing.
- `ThreadWork` (earlier work, not a plan in this list) covers queue/aside/quiet/follow-through/private-secret/live-restart/post-verify/non-archived timers; the `waitTimer` jobs were not moved onto it.

## Tests that exist, and how to assert "no unrelated reads"

- `viewer/test/app-polling-index.test.js:28` builds 160 files (>32 MiB), runs the real startup sweep, then wraps `fs.readFile`, `fs.readdir`, `fs.stat` for files whose dirname is `hub.threadsDir` and counts body reads per poll route; asserts zero body reads when settled. Copy this to assert that `threadBySession`, `pollWaiting`, `releaseLimits` etc. read only the named files: count reads per path in a Map, then assert the key set equals the expected ids. Also `:272` (external edits), `:387` (one pending flight).
- `viewer/test/app-thread-work.test.js:129` shows the stub-hub style: a fake `hub.allThreads` that counts calls; assert `scans === 0` after seeding.
- `viewer/test/app-snapshot.test.js`, `app-polling-admission.test.js` cover cache/read-gate behavior; `app-hub.test.js:4044` ("pollDead … without scanning idle archive") is the existing precedent for asserting a timer path does not scan the archive; `app-usage.test.js` covers `usage-poll`.
- Counting `State.allThreads` directly is also possible (`hub.state.allThreads = ...` wrapper) but file-level read counts are stronger because they also catch `hub.thread(id)` loops.

## Not checked

Production call rates (session requests, events per minute) and the real split of the 58-85 MB/s between scans, `hub.thread` loops and OS cache; every one of the 166 `hub.thread(` calls beyond the two timers; whether a name index would need external-edit reconciliation (ThreadWork does not handle external edits either); exact PT field coverage for each "PT" suggestion above (many need `sessions[].account`, `provider`, `status`, `template_id`, which `polling.js:13-15` drops for non-live sessions and `publicSession` may redact for live ones); which of the 68 sites run in practice in this workload; the Windows bridge or machine service.
