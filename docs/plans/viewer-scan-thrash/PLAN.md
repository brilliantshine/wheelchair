---
slug: viewer-scan-thrash
status: implementing   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-10
---

# Stop the viewer re-reading every thread

**Idea:** `IDEA.md`. **Map:** `MAP.md` (and `docs/maps/viewer-thread-scans.md`).

## Open Questions

(none)

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode two-part, chosen before PLAN.md existed. | Production is burning; the long tail of callers can follow. | user |
| 2 | Session -> thread lookup parses the thread id out of the session name (`wc-<threadId>-...`), confirms the session is in that thread, and falls back to an in-memory name index; never a full scan. | Names already carry the id; the index covers any name that does not. | defaulted |
| 3 | The 60 s `waitTimer` jobs (pollWaiting, releaseLimits, retryWaiting, pollMerged, expireCommands, packages.reconcileAll) work from narrow candidate sets (ThreadWork buckets or the polling projection) and never open archived threads or threads with nothing to check; no per-thread `hub.thread(id)` loop over all threads. | Map: these drive most of the reads; the data they test is already in the scan result or projection. | defaulted |
| 4 | Large hidden `sent` entries (measured on hearth: restart/succession context messages of 0.7-1.4 MB each, 5 MB of the 7.7 MB `7cbb5fd6db18.json`) move their bodies out of the thread file; `sent` also gets a byte bound, not only the 500-entry count. Nothing a user can see today is dropped. | Hearth measurement; IDEA constraint on chat history. | defaulted |
| 5 | Ended sessions' bulky fields (steps, turns and similar) leave the main thread file, kept where the Agents screen and history can still load them on demand. | Sessions are the other large record; ended ones are never needed on hot paths. | defaulted |
| 6 | Hot callers listed in MAP.md's "Hot paths" and "Timers" tables are in scope; startup-only, one-off and fallback callers go to Deferred. | Two-part mode. | defaulted |
| 7 | Corrections adopted from the Spec draft: D3 also covers `retryWaiting` on every reading event (`hub.js:348`), `project-lead.machineSeen` on every machine call (`project-lead.js:399`) and `autoUpdate.activeTurns`; D4's bound on `sent` is per entry (large hidden context bodies offloaded, duplicate `visible_text` dropped), not a total byte bound, because several readers only see in-memory `sent` (total bound goes to Deferred D9); D5 keeps the last 5 public steps inline (what the Agents screen shows, `agents.js:22-37`) and moves the rest to an append-only sidecar nothing reads yet. Supersedes the matching parts of 3-5. | Draft checked against code: `hub.js:348`, `project-lead.js:395-400`, `lead-input.js:624-626`. | defaulted |
| 8 | Migration is eager: the startup sweep compacts every thread file once (about 60 MB written once). | `compactThread` already reads every file at startup; one code path. | defaulted |
| 9 | The non-compact thread API returns the short stand-in for offloaded hidden context bodies, not the full body. | Pages use the compact form; nothing user-visible depends on those hidden bodies. | defaulted |
| 10 | Offload threshold for hidden context bodies: 16 KiB. | Measured contexts are 375-1,400 KB; normal entries average 2 KB. | defaulted |
| 11 | Overlap with 7cbb5fd6db18: keep the plan as it is; before building, merge main (with that thread if merged) and convert any new hot scan it adds. Shared work: balancer/usage/usage-poll/harnesses/settings/succession-policy scans stay in this plan; that thread was not doing them. (overlap card 91661fa8-ca9d-4ddb-95b6-e98cbe2d4499) | Collin picked it. | user |
| 12 | Overlap with d1ba1ff177aa: keep the plan as it is; merge main before building. Its new card-id scan (`comparison-media.js:84`) is occasional and goes to Deferred (D11). Shared work: cards/chat/hub scan changes stay in this plan; that thread was not doing them. (overlap card 75318690-a49d-47f8-bd7b-2ac069fa85f3) | Collin picked it. | user |
| 13 | No session-name index: lookup parses `wc-<12hex>-`; only non-matching names (test fixtures) fall back to a one-call scan. Supersedes the index fallback in 2. Ended sessions are trimmed only 10 minutes after ending. | Round 1: index served no production name; trim delay avoids late-hook miscounts. | review-round-1 |

## Spec

```mermaid
flowchart LR
  A[Agent tool call] -->|parse wc-id-| S1[threadSnapshot of its own thread]
  T[60 s timer / reading event / machine call] --> B[ThreadWork bucket for that job]
  B --> C[threadSnapshot of each candidate only]
  C --> J[Job runs as today under the lock]
  W[Thread save] --> K[compactRecord: offload big hidden sent bodies, trim ended sessions, compact JSON]
  K --> F[Smaller thread file]
  K --> X[Side files: brief store, sessions.jsonl]
```

### Goal

Routine hub work reads only the thread files it acts on. Hot thread files stop carrying multi-megabyte hidden bodies. What users see stays the same: chat, Agents screen, cards, exports.

### S1. Session name -> thread (Decision 2)

- No session-name index (review round 1). Every production session name is `wc-<thread id>-...` (`sessions.js:325-326`; ids are 12 hex, `threads.js:25-26`).
- Rewrite `threadBySession(hub, name)` (`threads.js:144`):
  1. If `name` matches `^wc-([0-9a-f]{12})-`, id = that match. Otherwise (only test fixtures make such names) fall back to today's full scan for that one call.
  2. No id -> 404 `calling session is unknown`, with the same status and message as today.
  3. `hub.threadSnapshot(id)` (404 -> the same 404), then confirm `sessions.some(s => s.name === name)` (else 404), and return `structuredClone(snapshot)`.
  4. For a matching name it never calls `allThreads()`.
- Callers that change no code but now take this path: `Hub.sessionRequest` (`hub.js:350`), `sessions.sessionRequest` (`sessions.js:2389`), board POST (`routes.js:943`), `/sessions/<n>/brief` (`routes.js:1368`) and `/keys` (`routes.js:1389`).
- `cards.js:511` (a message card to another lead) uses the same lookup in place of its scan. A 404 maps to the existing 422 `no lead by that name`, and the checks after it stay as they are (`cards.js:512-516`).
- A session that lives in an archived thread still resolves, because the brief view needs it. That costs one read of that one file.

### S2. The 60 s jobs and the per-event retry (Decision 3)

Add these kinds to `WORK_PREDICATES` (`thread-work.js:23`). Each predicate copies today's filter exactly. A predicate that throws counts the thread in, so a bucket can only be too wide. Each job loops over `await hub.threadWork.candidateIds(hub, kind)`. Where today's code reads a field from the scan record before taking the lock, it reads `hub.threadSnapshot(id)` instead and skips the thread on a 404. Everything after that (lock, `hub.thread(id)`, re-checks, actions) stays as it is.

| Job (file:line) | New kind and predicate (copied from) | Notes |
|---|---|---|
| `pollWaiting` (`threads.js:1327`) | `waiting_on_parent`: `depends_on_parent && !ready && !archived && sessions.length === 0 && parent` (`:1333`) | It reads the parent by id, as today. |
| `releaseLimits` (`sessions.js:2837`) | `limited_live`: `sessions.some(s => s.live && s.limited_until)`. No archived test, as today. | The time, `restart_hold`, `blocksDelivery` and `frozen` checks stay in the job (`:2840-2841`). |
| `expireCommands` (`hub.js:524`) | `waiting_command`: `!archived && cards.some(c => c.kind==='command' && c.state==='waiting' && !c.replaced && !c.retracted_at)` (the time-free part of `cards.js:825-827`) | The expiry time and `handoff.frozen` are checked on the snapshot, then under the lock, as today. |
| `pollMerged` part 1 (`threads.js:1286-1288`) | `merge_watch`: `!special && (!archived \|\| package_of) && ((selected && !sameSnapshot(_completion_sweeps?.[selected.identity]?.snapshot, selected)) \|\| pending.length)`, using `completion-merges.js:13-35` | Each worker builds `{thread, canonical, selected, pending}` from the snapshot. |
| `pollMerged` part 2 (`threads.js:1303-1305`) | `package_merge_watch`: `packages.ownedHere(t) && !archived && !special && package?.repository && package.items.some(i => i.thread && !i.merged_url)` | `map.get(item.thread)` becomes `await hub.pollingThread(item.thread).catch(() => null)`. The projection keeps `handed_off` (`polling.js:11` does not omit it), and a missing member gives `null`, as today. |
| `packages.reconcileAll` (`packages.js:476`), periodic path only | `package_reconcile`: `(package && ownedHere && !archived && !special && (_package_reconcile?.pending \|\| package.finished_at)) \|\| (_package_reconcile?.pending && (package_of \|\| _package_reconcile.coordinator))` (`:480-486`) | `startup: true` keeps its full scan. It runs once per process, and `hub.js:148` calls it. Also `reconcileInto` (`packages.js:261-289`), reached from here and from both `pollMerged` branches, stops calling `allThreads()`: it loads `threadSnapshot` for each linked item id (`coordinator.package.items[].thread`) plus every id in a new kind `package_reconcile_pending` (`t._package_reconcile?.pending === true`; a non-linked thread only matters while pending, `packages.js:276-289`, and processing clears `pending`, `:452-458`), drops 404s, and runs its existing loop over those records. |
| `sessions.retryWaiting` (`sessions.js:2776`): timer, every reading event (`hub.js:348`), usage probe (`usage-poll.js:48`), startup | `retry_waiting`: any one of (a) `sessions.some(s => s.live && s.status==='waiting')`; (b) `succession.needsReconcile(t)`; (c) `gatedPending(t) \|\| (!archived && active_lead's init_gate && gate.state!=='open' && !gate.freeze_retired_at)` (the persisted part of `succession.js:1224-1229`); (d) `!archived && currentLiveLead(t)?.queue?.length`; (e) `!archived && sessions.some(s => s.live && s.recovery)` | Snapshots of the candidates stand in for `threads`. The waiting list keeps its global `created_at` sort. `needsGatedReconcile(hub, snapshot)` still runs, including the in-memory `frozen` check.  `succession.gatedPending` is already exported. The explicit (a)-(e) predicate is the design; `needsQueueRetry` is not a superset (`sessions.js:2626-2635`). |
| `autoUpdate.flushPending` -> `activeTurns` (`auto-update.js:8`) | new kind `maybe_active`: `!archived && (sessions.some(s => s.live === true) \|\| asides.some(a => a.turn \|\| a.status === 'open'))`, then `threadSnapshot` | The full per-session and aside test (`auto-update.js:11-15`), including the `limited_until` time check, stays in `activeTurns` and runs unchanged on the snapshot. Busy threads are listed newest-updated first, as today (`state.js:733-741`). Opening threads with a live but idle session is accepted: they are few and live. |
| `project-lead.machineSeen` (`project-lead.js:399`), on every machine call | `project_lead_stop`: `project_lead && stop_pending` | The machine-key comparison and the lock body stay as they are. |

Then add one shared helper next to `ThreadWork`, `snapshotsFor(hub, kind)`. It takes `candidateIds`, reads each with `threadSnapshot`, drops 404s and keeps records for which the predicate still holds. Its order must not affect results: every job either sorts on its own or acts on each thread separately.

### S3. Other hot callers in this build (Decision 6)

| Site | Change |
|---|---|
| live-session counters: `usage.js:538` (`/usage`, every 30 s on the page), `settings.js:687`, `harnesses.js:15` (every 5 s while a machine is unreachable), `balancer.js:115`, `:133`, `:166` (every placement or switch), `succession-policy.js:51`, `usage-poll.js:44`, `:53` | New kind `has_live_session`: `sessions.some(s => s.live)`, with no archived test (today's counts include archived threads). Pass `await snapshotsFor(hub, 'has_live_session')` where `allThreads()` was passed. These are full records, so `account`, `provider`, `cli`, `template_id`, `recovery` and `switching` are all present (`usage-poll.js:13` needs `recovery`, which the polling projection strips, per `sessions.js:307`). |
| `peers.js:47` `listLeads` (`wc.js session leads`) | `snapshotsFor(hub, 'non_archived')`, then sort newest-updated first as `allThreads()` does today (`state.js:733-741`), so the output order is unchanged. `reachable()` already drops archived ones. It needs `cards`, `pinned` and `context`, which the projection omits (`polling.js:11`). |
| `peers.js:19`, `cards.js:888`, `assistant-actions.js:15`, `routes.js:1097` (each a lookup by id) | `hub.threadSnapshot(id)`. A missing or null id (e.g. `routes.js:1097` when no trial is active, `machine/lib/try.js:57`) skips the lookup; a 404 or 400 gives the same result as today's failed `.find` (undefined or null title). |
| `assistant-actions.js:10` | `hub.pollingThreads()` finds the assistant thread's id, then `threadSnapshot(id)` gives the full record passed on as `policy.source`. |
| `cards.js:38` `permitContext`, `consultation.js:43`, `boards.js:131` `moveItems`, `hub.js:285` `saveWithLeadName` | `hub.pollingThreads()`. Every field they read is in the projection (`archived`, `project`, `branch`, `multi_repo`, `target_pr`, `machine`, `lead_name`, `package_of`, `stub`, live sessions' role, status and name). `boards.js:55` already does this. |

Everything else that calls `allThreads()` is listed in Deferred.

### S4. Thread file size (Decisions 4, 5)

One function, `compactRecord(stateDir, thread)`, runs in `State.save`, `updateThread` and `compactThread` next to `sessionBriefs.compactThreadSessions` (`state.js:511`, `:542`, `:605`). It does four things:

1. **Duplicate `visible_text`.** Delete `visible_text` from a `sent` entry when it equals `text`. Every reader already falls back to `text` (`chat-sent.js:43-45`, `:67`; `succession.js:337`; `follow-through-publication.js:186`, `:198`). For an entry offloaded by rule 2, also delete `visible_text` even when it differs (a style trailer, `sessions.js:1073-1080`, `lead-input.js:614-628`): rows render from the `text` stand-in and `stripStyleTrailer` already drops the trailer (`chat-sent.js:43-45`, `:67`), so the rendered row is unchanged.
2. **Hidden context bodies.** (Rule 2 runs before rule 1, so one sweep reaches the final form.) The rule covers a `sent` entry with source `initialize` or `context` whose `text` starts with `[wc:init]\n` or `[wc:context ` and is over 16 KiB.
   - Save the full text with `sessionBriefs.ensureSaved(stateDir, thread.id, text)` (`session-briefs.js:160`). The save is durable and finishes before the thread file is written. It is addressed by content, so the live lead's identical `brief` shares the same file.
   - Set `text_ref` and `text_bytes` on the entry, and replace `text` with a **stand-in** that keeps the first line(s) up to and including the marker, then the JSON of only the facts the chat labels use: `thread`, `title`, `assistant`, `project_lead`, `by`, `predecessor.name` (`hub-common.js:242-262`, `follow-through-publication.js:180-199`). If the JSON does not parse, keep the marker alone (the same fallback as `publicContext`).
   - Leave `submit_id`, `queue_id`, `at`, `to`, `source`, `transcript_record` and `receipt_binding` as they are.
   - Add `state.readSentBody(id, entry)`, which returns the full text from `text_ref`, or `text` when there is no ref.
   - Strip `text_ref` and `text_bytes` from every API output that returns `sent` entries (`chat.js:467`, `routes.js:1019`, `publicEntries`, and `POST /threads/:id/open` for an already-open thread, `threads.js:293-297`, `routes.js:1324-1342`).
3. **Ended sessions.** The rule covers a session with `live === false`, `ended_at` more than 10 minutes ago, and `!sessionBriefs.isRecoverable(session, thread)` that has no `history_archived` flag. The 10-minute wait lets late hooks land on the full arrays first.
   - Append one JSON line `{name, archived_at, steps, turns}` (the full arrays) to `threads/<id>.sessions.jsonl` (mode 0600, flushed with fsync before the thread file is written, like `appendSent`, `state.js:460`).
   - Set `steps` to the raw entries of the last 5 steps that pass `publicSteps` (`follow-through-publication.js:156`). Delete `turns` and set `history_archived: true`.
   - Keep `step_counts`, `switches`, `queue`, `command`, `planning` and the rest: pages read ended leads' `queue` (`pages/thread.js:796`).
   - Add `state.readSessionHistory(id)`: the parsed lines, with the last line per name winning and bad lines skipped (as `readSent` does).
   - `deleteThread` also removes `<id>.sessions.jsonl` (`state.js:568`). The file name ends in `.jsonl`, so thread listings that keep only `.json` names ignore it (`state.js:293`).
4. **Compact JSON.** Thread files (`save`, `updateThread`, `compactThread`) are written with `JSON.stringify(record) + '\n'`. Settings and other files keep the `json()` helper (`state.js:21`).

**Migration.** `compactThread` (the startup sweep) also rewrites a file when rule 1, 2 or 3 applies, or when the file is not compact. Every file is fixed at the next restart, archived ones included, and any thread is also fixed on its next save. A second sweep rewrites nothing.

**What readers get.**
- Chat history: rows come from the transcript or from the stand-in, which renders the same label. `chat-sent.js:41` already hides `context` rows.
- Submit-id dedup: `submit_id` is unchanged.
- `history.js` decision times and the handoff export: these only use `user` or `card` entries, which are never offloaded.
- Agents screen: `activity()` gives identical output.
- The non-compact thread API: `sent[].text` for offloaded entries becomes the stand-in (Decision 9).

**Expected size** (simulated on a copy, read-only): `7cbb5fd6db18.json` goes from 7.89 to 2.10 MB, non-archived files from 11.8 to 4.1 MB, and the whole store from 101.7 to 60.5 MB.

### S5. Edge cases

- **External edits.** A thread file edited by hand while the viewer runs is not seen by the buckets until a hub save or a restart, which is how the existing ThreadWork timers already behave (`thread-work.js:36`). That gap goes in Accepted Risks. A 12-hex session name still resolves through the name parse.
- **A stale bucket entry** costs one `threadSnapshot`. The job then re-checks under the lock, as today.
- **A crash between the sidecar write and the thread write** leaves an orphan body or a duplicate history line: harmless, because the last line wins. A thread file is never written before its sidecar is safe on disk.
- **Hooks that arrive after a session ended** land within the 10-minute wait on the full arrays. One arriving after trimming may add steps or turns inline (a replayed start could be counted again); this is a rare path, see Accepted Risks.

### S6. Non-goals

- No change to what any page, card or export shows.
- No database.
- No change to restart-context content.
- No save-path rework (the re-read, the second parse, the projection rebuild).
- No change to the live lead's inline `brief`.
- The startup-only and rare callers stay as they are (see Deferred).

### S7. Routers and docs

- `viewer/AGENTS.md`: update the rows for `app/thread-work.js` (new kinds, `snapshotsFor`), `app/state.js` (compact thread JSON, `readSentBody`, `readSessionHistory`, the sessions sidecar) and `app/session-briefs.js` (it also stores sent bodies).
- `docs/guide`: no entry changes, because the user sees no change.

### Validation

Tests, as a numbered list the worker must map in its report:

New `viewer/test/app-scan-hot-paths.test.js`:
- **Fixture.** About 40 threads, 30 of them archived with sessions and steps, plus one thread that qualifies for each new kind.
- **Seeding.** Seed the hub the way `app-polling-index.test.js:62-72` does, with no timers.
- **Recorder.** Wrap `fs.readFile` for `threadsDir/*.json` and record basenames (`app-polling-index.test.js:73-76`). Also wrap `hub.state.allThreads` to count calls.
- **What each test asserts.** Zero `allThreads` calls (test 2 excepted, see there). The files read are a subset of the expected ids. No archived file is read unless that test names it.

The tests:
1. `sessionRequest` by a 12-hex name.
2. `sessionRequest` by a fixture-style name still resolves, with one `allThreads` call per lookup (`Hub.sessionRequest` looks up twice, `hub.js:349-351`, `sessions.js:2388-2389`); this test is exempt from the scan and file-read restrictions.
3. An unknown 12-hex-style name returns 404 without a scan.
4. (removed: no name index)
5. `/sessions/<n>/brief` for a session in an archived thread reads only that file.
6. `/keys` and board POST.
7. A cross-thread message card resolves the target lead.
8. `pollWaiting`
9. `releaseLimits`
10. `expireCommands`
11. `pollMerged`, both parts, with a stubbed `gh`, including a path that reaches `reconcileInto`.
12. `packages.reconcileAll` on the periodic path, through `reconcileInto`, reading only the coordinator, its linked members and threads with a pending mark; an unrelated archived thread with a processed (non-pending) mark is not read.
13. `retryWaiting`, for each of (a) to (e).
14. `Hub.event` with a reading.
15. `markMachineSeen` -> `machineSeen`
16. `flushPending` with an update pending reads only threads in `maybe_active` (a live session, an open aside, or an aside with an in-flight `turn`, which still defers the update), and the busy result (count and newest-first titles) equals today's, including a ready, ended-turn session with queued work before and after its `limited_until` passes.
17. `usage.summary`, `settings.describe`, `harnesses.describe`, `balancer.choose` and `chooseSuccessor`.
18. `listLeads` (order unchanged, newest-updated first), `reachTarget`, `commandOutcome`, and project-switch status with no active trial (title null, no error).
19. **Behavior holds:** for 8-13, a qualifying thread is still acted on, and a thread that stops qualifying after a save leaves its bucket.

In `viewer/test/app-thread-work.test.js`:

20. Each new kind enters and leaves its bucket on `apply`/`remove`, and a throwing predicate counts the thread in.

New `viewer/test/app-thread-storage.test.js`:

21. A >16 KiB `initialize` entry is offloaded, `readSentBody` returns the full text, and it shares one file with an identical `brief`.
22. The chat row ("Lead restarted", "Lead took over from X (account change)") is the same before and after, for unmatched rows.
23. `visible_text` equal to `text` is dropped, and the chat text is unchanged.
24. An ended non-recoverable session older than 10 minutes is trimmed (a younger one is not), `buildAgents` activity deep-equals the result before, the sidecar holds the full arrays, and a recoverable session is left alone. Also: an offloaded entry with a style-trailer `visible_text` renders the same chat row before and after.
25. The startup sweep migrates a legacy pretty file to compact and makes it smaller. A second sweep writes nothing, including for a style-trailer entry.
26. `deleteThread` removes `<id>.sessions.jsonl`.
27. Handoff export history is identical before and after.
28. `hasRecordedSentWithSpill` still finds an offloaded entry's `submit_id`.
29. Neither non-compact `/threads`, chat, nor a repeat `POST /threads/:id/open` contains `text_ref` or `text_bytes`, including for an offloaded entry that had a differing `visible_text`.

Commands:
```bash
npm --prefix viewer test -- test/app-scan-hot-paths.test.js test/app-thread-storage.test.js test/app-thread-work.test.js test/app-polling-index.test.js test/app-snapshot.test.js
npm --prefix viewer test -- test/app-hub.test.js test/app-merged.test.js test/app-packages.test.js test/app-command-card.test.js test/app-auto-update.test.js test/multi-repo-projects.test.js test/assistant.test.js
npm --prefix viewer test -- test/app-balancer.test.js test/app-switch.test.js test/app-usage.test.js test/app-harnesses.test.js test/app-succession-policy.test.js test/app-lead-list.test.js test/project-board.test.js test/project-lead.test.js
npm --prefix viewer test -- test/app-session-history.test.js test/app-post-verify.test.js test/app-compaction.test.js test/app-chat-sent.test.js test/app-chat.test.js test/app-activity.test.js test/app-durable-lead-delivery.test.js test/app-follow-through-publication.test.js
npm --prefix viewer test -- test/app-handoff.test.js test/app-handoff-ops.test.js test/app-lead-succession.test.js test/app-lead-succession-init.test.js test/app-live-restart.test.js test/app-codex-stop.test.js test/app-follow-through-quota.test.js
node test-support/pick-tests.js --base <merge-base>   # run every command it prints that is not above
```

**Check once built.** On hearth, after the restart that migrates the files, measure for 10 minutes. Disk reads by the viewer should be near idle with no agent activity. CPU and writes per event should be well below today's figures. This is the IDEA's measure. It is not a test.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|---|---|---|---|
| D1 | `cards.js:814` `sudoOutcome` scan | runs once per sudo outcome, which is a rare user action | planning | needs an index from `sudo_index` request id to thread (`cards.js:692` writes it) |
| D2 | `project-lead-actions.js:48` | project leads are off by default; the leak filter legitimately needs `cards` from outside threads, archived included | planning | needs an index of done-card PR URLs |
| D3 | `consultation.js:68`, `:100` | consults are occasional; `discoverExisting` was not traced (`project-lead.js:72-96`) | planning | likely `non_archived` snapshots |
| D4 | `routes.js:965` (non-lean `/threads`), `:176`, `:330`, `:387`, `:510`; `assistant.js:34`; `project-lead.js:114`, `:370` | user actions and toggles | planning | most can use the polling projection; `:330` needs archived threads |
| D5 | startup scans (`hub.js:128`, `:139`, `:154`), `auto-merge.js:195`, `handoff.js:374`, `sessions.js:3003`, `reconcileAll({startup})`; one-off `handoff.js:278`, `threads.js:651`; the pre-seed fallbacks and `chat.js:358` | each runs once per process or once per action | planning | — |
| D6 | Save-path costs: the full re-read of the previous file (`state.js:499`), the second `JSON.parse` (`:516`) and the projection rebuild per write | file sizes drop about 4x in this build | planning | measure again after shipping |
| D7 | The live lead's inline `brief` (716 KB on hearth) and queued `initialize` text | 17 `.brief` readers in 8 files, and recovery depends on them | planning | move to `brief_ref` while live, behind a reader helper |
| D8 | Restart context carries both `cards` and `open_cards` (327 KB each, `succession.js:351`) | changes what a restarted lead is told | planning | product decision |
| D9 | Total byte bound on `sent`, and the readers that only see the newest 500 entries in memory (`handoff.js:114`, `:214`, `cards.js:187`, `:220`, `:616`, `lead-recovery.js:364`, `threads.js:359`). The export already loses user history past 500 entries | the measured bulk is gone after S4; the export bug predates this plan | planning | make the readers spill-aware first, then add the bound |
| D10 | `delivered_ids` (3.9 MB across the store) and `cards` (19.8 MB) growth | not on hot paths after this build | planning | — |
| D11 | `comparison-media.js:84` card-id scan from the comparisons thread (only once that thread is merged) | runs per comparison post naming another thread's mockup, not on a timer | planning | needs a mockup card id -> thread index; archived owners matter for the refusal |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A thread file edited outside the hub while the viewer runs is missed by the new buckets until a restart (name lookups are unaffected: they parse the name) | Only State writes thread files; a hand edit mid-run is a rare path; existing ThreadWork timers share the gap | planning |
| Session history sidecar: a crash mid-append can leave a broken last line, and the next append joins onto it so the reader skips both | Needs a crash during the append itself; the thread file still keeps the last 5 public steps; nothing reads the sidecar yet | review-round-1 |
| A hook for an ended session arriving more than 10 minutes after it ended, after trimming, can double-count a step on the Agents screen | Late hooks that far after the end are rare; worst case is one extra count | review-round-1 |

## Review Rounds

### Round 1 — 2026-12-10

**Lanes:** intent: claude / opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `d682993bd`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Name index only helps non-`wc-<12hex>` names (fixtures) | upheld | S1: index removed; fallback scan only for non-matching names |
| intent | minor | `retry_waiting` (b)-(d) duplicates `queue_retry` | upheld | S2: reuse `needsQueueRetry` if it is a superset |
| mechanics | blocking | `reconcileInto` still scans every thread | upheld | S2: loads linked members + `package_reconcile_mark` bucket; tests 11-12 |
| mechanics | blocking | Project-switch status with no active trial would throw | upheld | S3: null id skips lookup; test 18 |
| mechanics | blocking | Lazy-seed test contradicts zero-scan assertion | upheld (minor) | Index removed; tests 2-4 rewritten |
| mechanics | blocking | `flushPending` opens every non-archived thread | upheld | S2: `maybe_active` bucket; time check stays in job; test 16 |
| mechanics | minor | Late hooks after trimming double-count | upheld | S4: trim only 10 min after end; leftover as Accepted Risk |
| mechanics | minor | Style-trailer `visible_text` keeps full body inline | upheld | S4 rule 1: stand-in for `visible_text` too; test 24 |
| mechanics | minor | `listLeads` order would change | upheld | S3: keep newest-updated sort; test 18 |
| mechanics | minor (rare path) | Sidecar append after a torn write | accepted-risk | Accepted Risks |

### Round 2 — 2026-12-10

**Lanes:** intent: claude / opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `12daff4cc`. **Outcome:** unclean.

**Changed since Round 1** (diff `d682993bd..12daff4cc` on PLAN.md): S1 name index removed (parse name; scan fallback only for non-matching names); S2 `reconcileInto` loads linked members + new `package_reconcile_mark` bucket; S2 `flushPending` uses new `maybe_active` bucket; S2 `retry_waiting` may reuse `needsQueueRetry`; S3 `listLeads` keeps its sort; S3 by-id lookups skip a null id; S4 rule 1 stand-in for differing `visible_text`; S4 rule 3 trims only 10 min after end; S5 late-hook text; tests 2-4, 11, 12, 16, 18, 20, 24 changed; two Accepted Risks added; Decision 13.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | "Prefer needsQueueRetry" clause leaves a choice and its condition is false | upheld | S2: explicit (a)-(e) is the design |
| mechanics | blocking | `package_reconcile_mark` opens processed archived marks | upheld (major) | Bucket is now pending marks only; test 12 rejects unrelated processed marks |
| mechanics | blocking | Style-trailer entry needs two sweeps | upheld (minor) | Rule 2 runs before rule 1 in one pass; test 25 |
| mechanics | minor | `maybe_active` admits idle live threads | upheld (wording) | Kept the bucket (few, live threads), clarified the time check; test 16 compares today's result |
| mechanics | minor | `activeTurns` title order | upheld | Newest-updated order kept |
| mechanics | minor | Test 2 still under read restriction | upheld | Test 2 exempt; exactly one scan |
| mechanics | minor | `visible_text_ref` not stripped from API | upheld | Added to exclusions and test 29 |

### Round 3 — 2026-12-10

**Lanes:** intent: claude / opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `4fdd091ae`. **Outcome:** clean (all upheld findings minor; fixed).

**Changed since Round 2** (diff `12daff4cc..4fdd091ae` on PLAN.md): S2 `retry_waiting` explicit (a)-(e) only; S2 `reconcileInto` bucket renamed `package_reconcile_pending` (pending marks only); S2 `activeTurns` keeps newest-first order and runs its test unchanged; S4 rule 2 runs before rule 1; S4 strips `visible_text_ref` too (later removed in round 3 triage); tests 2, 12, 16, 25, 29 changed.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `visible_text_ref` has no reader | upheld | Offloaded entries drop `visible_text`; no `visible_text_ref` |
| mechanics | blocking | Test 2 "exactly one scan" but two lookups happen | upheld (minor: test wording) | One scan per lookup |
| mechanics | blocking | Test 16 wording excludes closed aside with in-flight turn | upheld (minor: test wording; predicate already includes it) | Test 16 names `maybe_active` incl. in-flight aside turn |
| mechanics | minor | `POST /threads/:id/open` returns raw `sent` | upheld | Added to strip list and test 29 |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | S2: 60 s jobs, per-event retry and `activeTurns`/`machineSeen` on ThreadWork buckets; new kinds + `snapshotsFor` (tests 8-16, 19, 20) | `thread-work.js`, `threads.js` (pollWaiting/pollMerged), `sessions.js`, `hub.js` (expireCommands), `packages.js`, `auto-update.js`, `project-lead.js`, `test/app-scan-hot-paths.test.js`, `test/app-thread-work.test.js` | standard (Claude Code helper, claude-opus-5-5) | helper wc-T1 | brief cmds 1-3 | done |
| T2 | tricky. S4: `compactRecord` (offload context bodies, trim ended sessions, compact JSON), migration, API stripping (tests 21-29) | `state.js`, `session-briefs.js`, `chat.js`, `chat-sent.js`, `follow-through-publication.js`, `routes.js` (strip sites), `hub-common.js`, `test/app-thread-storage.test.js` | standard (Claude Code helper, claude-opus-5-5) | helper wc-T2 | brief cmds 1-3 | done |
| T3 | S1 name lookup + S3 hot callers + S7 routers (tests 1-3, 5-7, 17, 18); after T1 and T2 | `threads.js` (threadBySession), `cards.js`, `usage.js`, `settings.js`, `harnesses.js`, `balancer.js`, `succession-policy.js`, `usage-poll.js`, `peers.js`, `assistant-actions.js`, `routes.js`, `consultation.js`, `boards.js`, `hub.js` (saveWithLeadName), `viewer/AGENTS.md`, `test/app-scan-hot-paths.test.js` | standard (Claude Code helper, claude-opus-5-5) | helper wc-T3 | brief cmds | done |

## Log
- 2026-12-10 — Merged origin/main (`7f1ad0856`) cleanly into the branch. New `allThreads()` calls from it: `usage.js` `reconcileAgyLegacy` (one-time migration, stays) and `routes.js` `handleSettings` repo-law PUT (user action, like D4, stays); `comparison-media.js` stays (D11). No new hot scan to convert.
- 2026-12-10 — Decomposed into T1 (S2) and T2 (S4) in parallel, then T3 (S1, S3, S7), which shares `threads.js`/`hub.js` with T1, `routes.js` with T2 and needs `snapshotsFor`.
- 2026-12-10 — Hub refused every `session start`/`list` for over an hour (live viewer at ~93% CPU). Lead relayed Collin's permission to work around the app: T1 and T2 run as sub-lead Claude Code helper agents in their own git worktrees on branches `wc-T1`/`wc-T2`, same briefs; T3 the same way after both; hub verifiers skipped if the hub stays down.
- 2026-12-10 — Choice: T1, `retry_waiting` (`thread-work.js`, `sessions.js`): added a sixth arm `awaitingWaitingReceipt` for the start-from-waiting receipt loop main added to `retryWaiting` after the Spec was written.
- 2026-12-10 — Choice: T1, `package_reconcile_pending`: truthy `pending`, not `=== true` (wider only).
- 2026-12-10 — Choice: T1, `package_merge_watch`: includes the Spec's open-item clause.
- 2026-12-10 — Choice: T1, `reconcileInto`: stops scanning on the startup path too once the index is ready; only `reconcileAll({startup:true})` scans.
- 2026-12-10 — Choice: T1, `snapshotsFor`: falls back to a filtered full scan before the hub is initialized or without `threadWork`; exports `indexReady` and `holds`; probe bracketing around each snapshot read.
- 2026-12-10 — Choice: T1, `pollWaiting`/`releaseLimits`: non-qualifying threads skipped before the lock (under-lock checks unchanged).
- 2026-12-10 — Choice: T1, tests 13(a) and 14 stub `balancer.choose` (still scanning until T3).
- 2026-12-10 — T1 accepted (band: bigger-scout): validation re-run by sub-lead (64/64, 433/433); scout found no Spec deviation; weak spots (13(b)/(c) behaviour, sixth arm untested) go to T3.
- 2026-12-10 — Choice: T2, `compactRecord` lives in `session-briefs.js` (next to `ensureSaved`, now exported), called from `state.js` with `{now}`.
- 2026-12-10 — Choice: T2, rule 2 offloads only when a `[wc:context <kind>]` marker is present (at start or after `[wc:init]\n`); an init entry without one stays inline.
- 2026-12-10 — Choice: T2, stand-in parses like the renderer (style trailer stripped, ` Thread state:` kept); object JSON gives marker + facts (possibly `{}`), else marker alone.
- 2026-12-10 — Choice: T2, migration treats a body equal to `JSON.stringify(record)` with or without a final newline as compact.
- 2026-12-10 — Choice: T2, rule 3 adds no `steps` field to a session that had none.
- 2026-12-10 — Choice: T2, a failed body save or sidecar append leaves that entry/session unchanged; `save` does not throw.
- 2026-12-10 — Choice: T2, `routes.js` strip via a `withoutSentRefs` helper; tests `app-snapshot.test.js` (clean fixture now compact) and `project-lead.test.js` (matches compact JSON) adjusted.
- 2026-12-10 — T2 accepted (band: self): sub-lead read the code diff; helper's validation 53/53, 229/229, 242/242; integrated re-run pending with T3.
- 2026-12-10 — T3 dispatched as helper agent on branch `wc-T3` from the merged T1+T2 tip.
- 2026-12-10 — Choice: T3, `threadBySession`, cross-thread card and by-id lookups rethrow non-404 errors; by-id lookups treat 400 like 404.
- 2026-12-10 — Choice: T3, lazy `require('./thread-work.js')` at each converted call site; `snapshotOrNull` helper in `assistant-actions.js`.
- 2026-12-10 — Choice: T3, tests 13(a)/14 allow `has_live_session` reads; `project-lead.test.js` peer-discovery control thread now created through the API (external-edit Accepted Risk); consultation expiry test counts one scan; `lead-input.js` stubs export `PRIVATE_THREAD_FIELDS`; `assistant.test.js` stub hubs gain `pollingThreads`/`threadSnapshot`.
- 2026-12-10 — T3 accepted (band: bigger-scout): validation re-run by sub-lead (73/73, 306/306, 334/334); scout found no Spec deviation (minor: AGENTS.md kind list omits pre-existing `follow_through`).
