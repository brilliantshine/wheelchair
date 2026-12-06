# Map: viewer sluggishness (`viewer-sluggishness`)

Checked against worktree `HEAD` (`3723db81a6807684344fc220096872e52c920299`; `origin/main` is `43ff7dd6a0daf6193ac13072a083ce24caee880d`).
Existing maps checked and found stale against `origin/main`: `docs/maps/aside-turn-flow.md`, `docs/maps/chat-transcript-refresh.md`, `docs/maps/thread-handoffs.md`.

## End-to-end flow of the three bottlenecks

```text
1) Session start -> machine returns pending_initial + hub stores session.brief
     -> session finishes (stop / pollDead / archive / handoff / startup)
     -> brief + pending_initial remain in threads/<id>.json forever

2) 2s asideTimer -> hub.allThreads() -> stat every threads/<id>.json
     -> any recent write (< SETTLE_MS) or save()/updateThread() cache-delete
     -> fs.readFile + JSON.parse + normalizeThread + recursive Object.freeze

3) 2s thread.js poll -> GET /threads/:id/chat -> full chat assembly + JSON.stringify
     -> browser parses full JSON -> render() runs JSON.stringify signatures on all items & cards
```

---

## 1. Shedding finished sessions' `brief` and `pending_initial` & compacting existing thread JSON

### Where `brief` and `pending_initial` enter and live
- **`session.brief`**: Set in `startSession` (`viewer/app/sessions.js:432` for waiting sessions, `:518` for immediate starts) and passed in `startBody.brief` (`:548`). Also stored inside `session.unanswered_start.body.brief` when `startOnMachine` fails with `!error.status` (`:566`).
- **`session.pending_initial`**: Never created or read by the hub. `machine/service.js:1680` sets `session.pending_initial = resume ? '' : adapter.firstMessage(input, promptPath, name)` (which embeds the role prompt and `brief`) and `POST /v1/sessions/start` returns `session` (`machine/service.js:1161`). `viewer/app/sessions.js:575` runs `Object.assign(session, started, ...)`, copying `pending_initial` into `thread.sessions[]` on the hub, where it is only stripped from public views (`viewer/app/sessions.js:268`).

### Lifecycle, rollback, and retry points
- **Live / recoverable paths (must preserve `brief` / `pending_start` / `unanswered_start`):**
  - `status === 'waiting'` (`viewer/app/sessions.js:421-440`): `pending_start` holds the full start input (`brief` included) for `retryWaiting` (`:1605`). Cleared at `:524` when launched, or at `:399`, `viewer/app/threads.js:703`, `viewer/app/project-lead.js:225` if cancelled/failed.
  - `unanswered_start` (`viewer/app/sessions.js:565-568`): Set on network/timeout failure (`!error.status`) so `resumeUnanswered` (`:348-383`, `:1379`) can retry the same `attempt_id`. Cleared on retry success/HTTP error (`:355, :359`) or post-verify cancel (`:1510`).
  - `replacedWorker` / `post_verify_cancel_pending`: `threads.js:704` marks `post_verify_cancel_pending = true` while `live` is still true until `cancelPostVerifySessions` (`sessions.js:1504-1514`) calls `stopManagedSession`.
- **Finished transitions (safe to shed `brief` and `pending_initial`):**
  - `stopManagedSession` (`viewer/app/sessions.js:1447-1470`): `live = false; status = 'stopped'; ended_at = ...`.
  - `pollDead` (`viewer/app/sessions.js:1568-1583`): `live = false; status = 'ended'; ended_at = ...`.
  - `threads.archive` / upload-cleanup failure (`viewer/app/threads.js:498, 517`): `live = false; ended_at ||= ...`.
  - `hub.init` imported-thread startup cleanup (`viewer/app/hub.js:97-103`): `live = false; status = 'ended'; ended_at = ...`.
  - `handoff-ops` stop (`viewer/app/handoff-ops.js:90`): `live = false; status = 'stopped'; ended_at = ...`.
  - `startSession` non-recoverable failure (`viewer/app/sessions.js:563` when `error.status` is set, or `:399` when waiting `post_verify` is gone) and `project-lead.js:224`: `live = false; status = 'failed' | 'stopped'`. (If `unanswered_start` is present on `!error.status`, the session is recoverable until retried or cancelled.)

### Prompt & UI consumers, exports, and history
- **`agents.js` `displayTitle` (`viewer/app/agents.js:9-14`)**: For non-lead sessions without `session.title`, falls back to the first non-marker line of `session.brief`, else `session.role`. Shedding `brief` without preserving a derived `session.title` will cause untitled finished sessions on the Agents screen to display `session.role` instead.
- **`agents.js` `has_brief` & `GET /api/sessions/:name/brief` (`viewer/app/agents.js:87`, `viewer/app/routes.js:1280-1285`, `viewer/pages/agents.js:361`)**: `has_brief` becomes `false` when `brief` is shed, hiding the "Read its brief" button for finished sessions (`routes.js:1284` already returns `404` when `target.brief` is absent).
- **Exports & history**: `viewer/app/handoff.js` does not export `session.brief` or `session.pending_initial`; `viewer/app/state.js:145-154` (`appendSent`) stores sent user/app history separately in `<id>.sent.jsonl`.
- **Compacting existing thread JSON**: `normalizeThread(record)` (`viewer/app/state.js:65-86`) already runs on every `thread(id)`, `save()`, `updateThread()`, and `cachedThread()` and already compacts finished `internal_agents` via `retainEndedChildren(record)` (`:58-63`). Note that `cachedThread()` is an unlocked read path (`app-snapshot.test.js:114-127` requires list/read to not block on held thread locks), so persisting compacted JSON to disk belongs on `save()`/`updateThread()` or a startup/locked migration pass, while `normalizeThread()` strips finished `brief`/`pending_initial` in memory immediately on cold start.

---

## 2. 2s aside timer scan & `State` thread cache

### Current 2s aside timer (`viewer/app/hub.js:129`)
- Every 2000 ms, `this.asideTimer` calls `this.allThreads()` (`viewer/app/state.js:245-252`), which `readdir`s `threadsDir` and calls `cachedThread(file)` on **every** `.json` file (including archived threads), then filters `asides.needsPump(t)` (`viewer/app/asides.js:235`) and `t.pending_cancels?.length`.
- **Targeted pending-work owners**:
  - Startup (`hub.init`, `viewer/app/hub.js:94-139`): already iterates `allThreads()` once (can seed a pending set of thread IDs where `asides.needsPump(t) || t.pending_cancels?.length`).
  - Mutations that can make a thread pending or clear it: `asides.create`, `asides.change`, `asides.pass` / `applyResult` (`viewer/app/asides.js`), `threads.archive` (`viewer/app/threads.js:464-476`), `handoff` (`viewer/app/handoff.js:230-252`), and `asides.sweepCancels` (`viewer/app/asides.js:237-260`).
  - `hub.state.afterThreadWrite` (`viewer/app/hub.js:53-56`, invoked at `state.js:180, 206` inside `save()` and `updateThread()`) sees every hub thread write and can maintain the pending-aside/cancel ID set without scanning all threads.

### State cache, repeated parse/deep-freeze, and external-state expectations
- **Why active writes cause repeated parse/deep-freeze**:
  - `save()` (`viewer/app/state.js:179`) and `updateThread()` (`:205`) call `this.threadCache.delete(file)` instead of populating `threadCache`.
  - Even if populated, `cachedThread()` (`:217-219`) rejects any cached entry where `Math.max(cached.mtimeMs, cached.ctimeMs) >= cached.checkedAt - SETTLE_MS` (`SETTLE_MS = 2000`, `:12`), forcing a full `fs.readFile` + `JSON.parse` + `normalizeThread` + recursive `Object.freeze` (`:222-229`) on every read within 2 s of a write.
  - Callers of `hub.save(thread)` sometimes mutate `thread` afterward and save again (e.g. `viewer/app/sessions.js:526` -> `:560-595`), so `save()`/`updateThread()` cannot freeze the caller's mutable `thread` object in place; a cached snapshot must be cloned before freezing.
- **Cold-start / external-state contract (`viewer/test/app-snapshot.test.js`)**:
  - `app-snapshot.test.js:29-75` explicitly tests that external writes to `threads/<id>.json`—even with `utimes` reset to match the old `mtimeMs`/`size`/`ino` within `SETTLE_MS` (`:37-43`)—are detected by `threadSnapshot()` and `allThreads()`, while settled files (`> SETTLE_MS`) hit the cache with `reads === 1` (`:64-74`).
  - `app-snapshot.test.js:76-82` tests `list` returning cached snapshots with `reads === 0`.
- **Unbounded cache residency**:
  - `this.threadCache` (`state.js:97`) has no max size or eviction; `allThreads()` only deletes entries for unlinked files (`:249`). Keeping `asideTimer` off `allThreads()` avoids loading archived/idle threads on every 2 s tick, and bounding `threadCache` (e.g., LRU/size cap or keeping unarchived/recent threads) prevents unbounded memory growth.

---

## 3. Cheap unchanged `/chat` responses & client serialization

### Server `/chat` assembly and invalidation sources
`GET /wheelchair/api/threads/:id/chat` (`viewer/app/routes.js:1132-1140`) calls `hub.chat(id)` (`viewer/app/hub.js:503-526`) -> `chat.chatWithSnapshot(hub, id)` (`viewer/app/chat.js:140-211`).

Every `/chat` response depends on:
1. **Thread snapshot** (`chat.js:141`): `thread.updated_at` / snapshot identity, plus `views.discoverSlug` (`:143-148`) if `!thread.slug`.
2. **Lead transcripts** (`chat.js:49-82, 149`): `hub.transcripts` stores `{ gen, end, hash, parsedKey, parsed, lastRead, thread }` per `${thread.machine}/${session.name}`.
   - **Late transcripts**: `sessionChatItems` revalidates live sessions every call and ended sessions until `ENDED_REVALIDATE_MS = 30_000` (`:47, 58`) via `/v1/sessions/:name/transcript?known=gen:end`, or falls back to `session.transcript_path`.
3. **Settings** (`chat.js:153-155, 176-177`): `tool_steps`, `verification`, `project_verification`. (`hub.settingsRevs`, `hub.js:85-88`).
4. **Assistant cross-thread notices** (`chat.js:156-162`): when `thread.assistant` is true, reads `source._assistant_notices` across `await hub.allThreads()`.
5. **Parent thread** (`chat.js:53, 166, 183-184`): `thread.parent` snapshot (`parent_pr_url`, `parent_prs`, `thread.parent_title`).
6. **Plan status & documents** (`chat.js:170, 201`): `views.currentStatus(hub, thread)` and `documents.list(thread, hub)` (local worktree `PLAN.md`/docs or `remote-plan.js` cache refreshed at `hub.js:523`).
7. **Board group** (`chat.js:173`): `boards.getThreadGroup(hub, thread)` reading `boards.json` (`viewer/app/boards.js:18-19`).
8. **Hub in-memory `handoffStatus`** (`hub.js:506-507, 520-524`): `result.thread.export`.
9. **Timer-driven field** (`chat.js:168`): `card.starting_fresh` on `command` cards with `state === 'starting'` flips from `true` to `false` 10 s after `card.starting_at` with no thread write.
10. **Stub computed fields** (`routes.js:1134-1138`): `stub_text`, `stub_attachments`.

### Client consumers and rendering dependencies
- **`viewer/pages/thread.js`**:
  - Polls `T + '/chat'` every `POLL_MS = 2000` (`:8, :3061, :3363`) via `window.wcPoller` (`viewer/pages/nav.js:6-15`).
  - On every response, `fetchChat()` parses JSON, sets `data = out`, and calls `render()` (`:3086, :3109`).
  - `render()` (`:2956-3035`) runs `JSON.stringify` in `sync(...)` (`:433-438`) for `copy`, `files`, `stub`, `wait`, `dead`, `pinned`, plus `headSignature()`, plus a massive `chatSig = JSON.stringify([data.items, ..., data.cards, ...])` (`:3003`), plus per-item/per-card `JSON.stringify` inside `renderChat()` (`:1362, :1511, :1533, :1566, :1570, ...`).
  - Note: `thread.js` also has client-local state (`pending`, `takingBack`, `sendingNow`, `pressing`, `cardErrors`, `commandSending`, `ideaOpen`, `deferredOpen`, `pinsFolded`, `packageSummaries` / `packageStages` for packages at `:3066-3084`) that still need `render()` when local actions mutate them, even if `/chat` returns `304 Not Modified` / unchanged.
- **`viewer/pages/assistant-popup.js:549-562`**: Polls `threadApi(c) + '/chat'` every 2 s when open / 10 s when closed via `wcPoller`, parses JSON, updates `c.data`, and calls `render()`.
- **One-shot `/chat` callers** (do not poll, expect `200` JSON): `viewer/pages/threads.js:436` (preview fetch), `viewer/pages/doc.js:50`, `viewer/pages/picture.js:106, 120`.
- **HTTP `ETag` / `If-None-Match` -> `304 Not Modified`**: Not currently used in `routes.js` (`send()` at `:40-50` always writes JSON with `cache-control: no-store`). Using `ETag` / `If-None-Match` -> `304` preserves `200` JSON for all non-conditional callers (`doc.js`, `picture.js`, `threads.js`, tests) while allowing `thread.js` and `assistant-popup.js` to skip transfer, `res.json()`, and `render()` when unchanged.

---

## 4. Rollout, tests, and performance probes

### Single PR vs separate rollout
All three fixes live inside `viewer/` (`viewer/app/*` and `viewer/pages/*`) served by the single `wheelchair-viewer` process (`./install.sh` restarts it). No `machine/` wire-protocol change is required (`sessions.js` can drop `pending_initial` on receipt), and conditional `ETag`/`304` on `/chat` is backwards-compatible with any caller not sending `If-None-Match`. **All three fixes can ship in a single PR.**

### Existing tests covering these seams
- `viewer/test/app-snapshot.test.js` (`cachedThread`, `SETTLE_MS`, external edits, `list` / `chat` snapshot reuse)
- `viewer/test/app-asides.test.js`, `viewer/test/app-asides.spec.js` (aside lifecycle, `needsPump`, `sweepCancels`)
- `viewer/test/app-chat.test.js`, `viewer/test/app-hub.test.js` (`/chat`, `hub.transcripts`, `ENDED_REVALIDATE_MS`)
- `viewer/test/app-agents.test.js`, `viewer/test/app-ended.test.js`, `viewer/test/app-session-meta.test.js` (session brief/ended/title behavior)
- `viewer/test/app-chat-stability.spec.js` (thread page polling & rendering stability)

### Concrete performance probes for verification
1. **Thread JSON size & compaction probe**: Measure `stat.size` of a fixture thread JSON with finished sessions (large `brief` + `pending_initial`) before and after `stopManagedSession` / `pollDead` / `save()`, verifying `brief` and `pending_initial` are absent on finished non-recoverable sessions and present on live/waiting/`unanswered_start` sessions.
2. **2s `asideTimer` & `State` cache probe**: Instrument `fs.stat` / `fs.readFile` / `JSON.parse` counts on `threadsDir` across multiple 2 s `asideTimer` ticks and after `hub.save(thread)` with N=50 idle/archived threads; verify idle ticks do 0 `readdir`/`stat`/`readFile` calls and post-`save()` reads do 0 `readFile`/`JSON.parse` calls.
3. **`/chat` 304 & browser serialization probe**: Issue repeated `GET /wheelchair/api/threads/:id/chat` with `If-None-Match` from `thread.js` / test client; verify `304` status + empty body when unchanged, and `200` + new `ETag` on each invalidation source (thread write, transcript update, parent PR change, `starting_fresh` 10 s expiry, assistant notice, settings/board change).

---

## What we did not look at
- Real managed state files under `~/.local/state/wheelchair/` (forbidden by brief).
- `viewer/app/views.js` (`features` / `list` polling endpoints) and `viewer/pages/threads.js` list polling beyond its `/chat` preview fetch.
- `viewer/pages/aside.js` internals beyond `WCAside.update(data, changed)` call site in `thread.js:3015`.
- `machine/service.js` outside `/v1/sessions/start` (`:1125-1175`), `prepareLaunch` (`:1665-1695`), and `checkReady` (`:1820-1855`).
