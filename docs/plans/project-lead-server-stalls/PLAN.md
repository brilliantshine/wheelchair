---
slug: project-lead-server-stalls
status: verifying
created: 2026-12-02
---

# Stop Project Leads from Stalling the Server

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Precompile the Project Lead cross-project redaction matcher (`forbidden` strings and `outsideUrls`) into chunked `RegExp`s once per `dispatch`, preserving exact case-sensitivity and URL boundary matching. | Spreading two `Set`s and running linear `.includes()` / `containsUrl()` scans on every string and object key freezes Node's single event loop on large projects. Precompiled regexes keep identical redaction behavior in one pass. | defaulted |
| 2 | Make `routes.listThreads` lock-free on the read path (using `hub.readSnapshot`, `discoverSlug` + `views.recordSlug`, and `views.currentStatus`), matching `views.features`, and add an optional `{ include }` filter predicate. | Holding `hub.withThread` for every visible thread in `listThreads` causes `GET /api/threads?view=list` (and scoped Project Lead reads) to stall behind a waking Project Lead's lazy startup or any other busy thread. `views.features` already uses this lock-free snapshot pattern. Keeping `POST /threads/:id/messages` under `withThread` preserves `start_error`, concurrent first-send deduplication, and queue ordering. | defaulted |
| 3 | In `assistant-actions.js` (`threads` and `thread`), pass an `include` filter to `routes.listThreads`, read cached `hub.readSnapshot` instead of uncached `hub.thread`, clean only the projected fields (`openCards`, `visibleSummary`, `queued`), and for `thread` filter `chat.items` to `['human', 'assistant', 'context']` and clean backwards from the end until 30 surviving items are collected. | Avoids reading and deep-cleaning every thread in the project (including `sent`, `delivered_ids`, `asides`, `peer_log`, full session briefs/steps/turns, closed cards, and thousands of `tool` chat items) while producing the exact same output and privacy boundary. | defaulted |
| 4 | In `viewer/app/chat.js`, fetch lead session transcripts in parallel with `Promise.all` (preserving session order), and short-circuit machine HTTP calls for explicitly ended lead sessions (`session.live === false && Boolean(session.ended_at)`) once their final transcript has been fetched and cached, tracking finalized cache entries in a separate `WeakSet` (not as a new property on the cache entry object). | Unarchivable Project Lead threads accumulate ended lead sessions that were being polled sequentially every 2 seconds. Using a `WeakSet` preserves the exact cache entry key shape tested by `app-chat.test.js`, and requiring `session.live === false && Boolean(session.ended_at)` avoids caching in-flight or test sessions that omit `live`. | defaulted |
| 5 | Supersedes #1: replace regex compilation with pre-built `forbiddenList` (filtered to `length >= 8`) and `outsideUrlList` (trailing `/` trimmed once) arrays created once per `dispatch()`, keeping `containsUrl()` exact semantics. | Compiling regexes over large `peer_log` messages can itself block for ~1.9s on Node 22 and adds subtle privacy-critical complexity. Pre-building the arrays once per `dispatch` eliminates per-string Set spreading, preserves 100% exact legacy matching (including edge-case `/` URLs), and combined with Spec 3's field scoping eliminates the event-loop stall. | review-round-1 |
| 6 | Extend lock-free snapshot reads to `hub.chat(id)` (tracking `transcriptPending` without holding `withThread` across transcript reads) and add lock-safe legacy provider migration (`readSnapshot(id, { locked: false })`) so waking a stopped Project Lead does not freeze the Project Lead's own chat page either. | `hub.chat` serves the Project Lead's own chat page; keeping it behind `withThread` left that page frozen during lazy startup. Using `readSnapshot(id, { locked: false })` ensures legacy provider migration still acquires `withThread` safely before saving. | review-round-1 |
| 7 | Supersedes #4's permanent cache hit for ended sessions: use a 30-second TTL revalidation window (`WeakMap` `endedCheckedAt`) for explicitly ended sessions instead of skipping revalidation forever. | Machine transcript reads can return a kept copy while a source file is temporarily missing and later hooks can append data. A 30s TTL cuts 2s poll load 15x while still picking up late-arriving data. | review-round-1 |
| 8 | Keep read-path persistence (`readSnapshot` legacy migration, `views.recordSlug`, `views.currentStatus`) synchronous when the thread lock is free and offload it to deduplicated background `withThread` work when `hub.isThreadLocked(id)` is true. | Preserves immediate persistence for normal unlocked reads (and existing snapshot tests) while guaranteeing that a busy thread with a newly discovered slug, changed `PLAN.md` status, or legacy provider migration never stalls `listThreads` or `chat`. | review-round-2 |
| 9 | Keep all lean summary fields intact (including `peer_log`, `imported.history`, and `handoff_op`), and make `clean(value, field)` in `viewer/app/project-lead-actions.js` a single cooperative-yield `async` function with a `sliceStart` timer shared across the entire `dispatch()` call, yielding via `setImmediate` every ~10ms across array and object visits. | Preserves 100% of Project Lead / assistant / package coordinator data visibility, eliminates duplicate sync/async cleaning walks, and guarantees that neither nested arrays nor hundreds of short rows can starve Node's event loop for unrelated HTTP polls. | review-round-5 |
| 10 | Keep the full fix (lock-free thread-list and chat reads, privacy-filter scoping + cooperative yields, and ended-session polling TTL) and continue review. | User confirmed keeping lock-free chat reads rather than narrowing scope. | user |
| 11 | Stay in Thorough mode and run the check on the updated plan. | User confirmed verifying the three small fixes in PLAN.md rather than switching to Two-part mode. | user |

## Spec

```mermaid
flowchart TD
  A["Viewer or Project Lead read arrives"] --> B{"Which path?"}
  B -- "Thread list or chat poll" --> C{"Active handoff running?"}
  C -- "yes (chat)" --> D["Wait for handoff lock, then assemble"]
  C -- "no" --> E["Read cached snapshot without waiting on thread lock"]
  E --> F{"Needs disk save (slug, status, migration)?"}
  F -- "lock free" --> G["Save under thread lock immediately"]
  F -- "lock busy" --> H["Return fresh value now and queue background save"]
  E --> I["Fetch lead transcripts in parallel (30s cache for ended sessions)"]
  B -- "Project Lead scoped read" --> J["Filter to project threads before reading snapshots"]
  J --> K["Walk and redact using pre-built outside lists"]
  K --> L{"10ms slice elapsed?"}
  L -- "yes" --> M["Yield event loop to other requests, then resume"]
  L -- "no" --> N["Return cleaned response"]
  M --> K
```

### 1. Pre-built cross-project redaction matcher (`viewer/app/project-lead-actions.js`)

- Keep the existing `forbidden` and `outsideUrls` set construction in `dispatch()` (`viewer/app/project-lead-actions.js:33-46`), including the `source.project` exclusion loop.
- Replace the per-call Set-spreading `containsOutside` closure with arrays built **once** per `dispatch()` call:
  - `const forbiddenList = [...forbidden].filter((part) => typeof part === 'string' && part.length >= 8);`
  - `const outsideUrlList = [...outsideUrls].map((url) => url.replace(/\/$/, ''));` (do not drop empty string `""` produced from a `"/"` URL, preserving exact legacy `containsUrl` behavior).
- Update `containsUrl(text, trimmedUrl)` (or keep `containsUrl` accepting a pre-trimmed URL while trimming `text` once per string in `containsOutside`):
  - Compute `const trimmed = value.replace(/\/$/, '')` once per string in `containsOutside(value)` when `outsideUrlList.length > 0`.
  - Check `forbiddenList.some((part) => value.includes(part)) || (outsideUrlList.length > 0 && outsideUrlList.some((url) => containsTrimmedUrl(trimmed, url)))`, where `containsTrimmedUrl(trimmed, url)` searches `trimmed.indexOf(url)` in a loop and returns `true` when `!/^(?:[a-z0-9\/_?#=&%\-]|\.[a-z0-9])/i.test(trimmed.slice(index + url.length))`.
- Make `clean(value, field)` in `dispatch()` a single cooperative-yield `async function clean(value, field)` (no duplicate sync copy), keeping its exact traversal semantics (same `containsOutside`, `cards` open-item filter, `reach`/`permit` replacement, object-drop conditions, and key filtering):
  - Initialize `let sliceStart = performance.now()` (`require('node:perf_hooks').performance`) **once per `dispatch()` call** (shared across all `await clean(...)` calls in that request, so hundreds of individually short rows share the same 10ms yield budget).
  - Inside `clean`, before visiting each array element or object entry, if `performance.now() - sliceStart >= 10`, `await new Promise((resolve) => setImmediate(resolve))` and reset `sliceStart = performance.now()`.
  - Keep `policy.clean = clean` and `policy.cleanChat = (items) => clean(items)` (both async). Update `cleanGroups` and `cleanItems` (`viewer/app/project-lead-actions.js:78-88`) to be `async` helpers using `Promise.all` that `await` each `clean(...)` call before applying `?? '[redacted]'` and object spreads, and `await` them in the `board` and `board-group` response returns. All callers in `assistant-actions.js` also `await` `policy.clean` and `policy.cleanChat`.

### 2. Lock-safe snapshot reads, non-blocking refresh persistence, and lock-free `routes.listThreads` (`viewer/app/hub.js`, `viewer/app/views.js`, `viewer/app/routes.js`)

- **`viewer/app/hub.js`:**
  - Add `isThreadLocked(id) { return this.threadLocks.has(id); }` and a deduplicated background-persistence helper `scheduleBackground(key, id, operation)` (using a `this.backgroundOps = new Set()` initialized in the constructor): if `this.backgroundOps.has(key)` return; add `key`, run `this.withThread(id, operation).catch(() => {}).finally(() => { this.backgroundOps.delete(key); })`.
  - Update `readSnapshot(id, { locked = true } = {})`:
    - Read `const thread = await this.threadSnapshot(id)`.
    - If `!thread.provider && thread.cli && thread.sessions?.length`:
      - When `locked` is `true` (default, caller already holds `withThread`), return `this.thread(id)` as today.
      - When `locked` is `false`: if `!this.isThreadLocked(id)`, return `this.withThread(id, () => this.thread(id))` so legacy provider migration persists immediately under the lock; if `this.isThreadLocked(id)`, call `this.scheduleBackground(\`migrate:\${id}\`, id, () => this.thread(id))` and return `{ ...thread, provider: require('./providers.js').providerOf(thread.cli) }` immediately without waiting on the held lock.
    - Otherwise return `thread` (read-only snapshot, no lock).
  - Add `withTranscriptRead(id, operation)` on `Hub` that increments/decrements `this.transcriptPending` for `id` (protecting `pruneTranscripts()`) without acquiring `this.withThread(id)`. Keep `withChatThread(id, operation)` intact for existing callers/tests.
  - Update `Hub.chat(id)` (`viewer/app/hub.js:403-419`): **preserve the full wrapper** (export eligibility, public `handoff_op` projection, `remotePlan.refresh`, and background `refreshHandoffStatus`) using a side-effect-free `assemble` helper that calls `const { result, thread } = await chat.chatWithSnapshot(this, id)` and computes `export` and `handoff_op` from that same raw snapshot (leaving `chat.chat(hub, id)`'s return shape untouched for direct callers `asides.js` and `app-chat.test.js`):
    - Run `let snapshot = this.runningHandoffOps.has(id) ? await this.withChatThread(id, assemble) : await this.withTranscriptRead(id, assemble);` so an active import/advance/undo keeps its existing serialized behavior (never exposing `handoff_op: null` to falsely unfreeze the browser composer, and never racing with the op), while all other reads (including a Project Lead waking up or a thread with a genuinely failed `handoff_op` while an unrelated lock holder runs) stay lock-free.
    - Immediately after `assemble` returns:
      - If `this.runningHandoffOps.has(id)` is `true` (a handoff op started while transcripts were being read), re-run `snapshot = await this.withChatThread(id, assemble)`.
      - Else if `snapshot.thread.handoff_op` is truthy, re-read `const latest = await this.threadSnapshot(id)`: if `this.runningHandoffOps.has(id)` is now `true`, re-run `snapshot = await this.withChatThread(id, assemble)`; else if `!latest.handoff_op || latest.handoff_op.last_error !== snapshot.thread.handoff_op.last_error || latest.handoff_op.claim_landed !== snapshot.thread.handoff_op.claim_landed`, re-run `snapshot = await this.withTranscriptRead(id, assemble)` so `export` and `handoff_op` always come from one consistent snapshot and stale Retry/Cancel controls are never returned after an op completes or is cancelled.
    - Compute `refresh` and update `this.handoffStatusAt` once on the final `snapshot` right before calling `remotePlan.refresh` and `refreshHandoffStatus`, so any discarded `assemble` pass does not consume the 60s refresh window.
- **`viewer/app/views.js`:**
  - Export `recordSlug` from `viewer/app/views.js`.
  - In `recordSlug(hub, snapshot, slug)` (`viewer/app/views.js:64-74`):
    - Extract `const expectedWorktree = primaryRepo(snapshot).worktree`.
    - Define the locked persistence operation: `const persist = async () => { const thread = await hub.thread(snapshot.id); if (thread.target_pr || !expectedWorktree || primaryRepo(thread).worktree !== expectedWorktree) { delete snapshot.slug; return; } if (thread.slug) { snapshot.slug = thread.slug; return; } thread.slug = slug; await hub.save(thread); if (hub.registerPlan) await hub.registerPlan(path.join(primaryRepo(thread).worktree, 'docs', 'plans', slug)); };`.
    - Set `snapshot.slug = slug`. If `hub.isThreadLocked?.(snapshot.id)`: schedule `persist` via `hub.scheduleBackground(\`slug:\${snapshot.id}\`, snapshot.id, persist)` (or fire-and-forget `hub.withThread(snapshot.id, persist).catch(() => {})` if `scheduleBackground` is absent) and return immediately (`false` indicating deferred). Otherwise `await hub.withThread(snapshot.id, persist)` and return `true`.
  - In `readStatusLocked(hub, thread, { mutable = false } = {})` (`viewer/app/views.js:143-158`): when `!mutable`, after reading `const record = await hub.thread(thread.id)`, if `!record.slug`, return `record.last_status || null` without saving (so a deferred status write cannot persist a status for a speculative slug that deferred `recordSlug` rejected, while an already-saved `record.slug` continues to update status even if `record.target_pr` was later set by a permit approval).
  - In `currentStatus(hub, snapshot)` (`viewer/app/views.js:160-168`):
    - Compute `const remote = await remotePlan.isRemote(hub, snapshot)` and `const status = await readStatus(snapshot, { isRemote: remote })`.
    - If `remote || status === snapshot.last_status`, return `status || null`.
    - Otherwise (disk or archived-branch git status differs from `snapshot.last_status`, including `archived && slug && last_status === undefined && branch`):
      - If `hub.isThreadLocked?.(snapshot.id)`, schedule `() => readStatusLocked(hub, snapshot)` via `hub.scheduleBackground(\`status:\${snapshot.id}\`, snapshot.id, () => readStatusLocked(hub, snapshot))` and return `status || null` immediately without waiting on the held lock.
      - Otherwise `return hub.withThread(snapshot.id, () => readStatusLocked(hub, snapshot))` as today.
- **`viewer/app/routes.js` (`listThreads(hub, lean = true, options = {})`):**
  - Load `const allVisible = await visible(hub, await hub.allThreads())`.
  - Determine `const selected = typeof options.include === 'function' ? allVisible.filter(options.include) : allVisible`.
  - If any thread `pkg` in `selected` has `pkg.package`, also include in `toRefresh` (deduplicated by `id`) every `allVisible` thread matching `t.package_of === pkg.id` **or** whose `t.id` is referenced in `(pkg.package.items || []).map((i) => i.thread)`, so `packages.itemStates(thread, byId)` sees freshly discovered slugs and plan statuses identical to an unfiltered `listThreads` call. Otherwise `toRefresh = selected`.
  - Compute `machineKeys` for `new Set(toRefresh.map((thread) => thread.machine))`.
  - Replace the unconditional `hub.withThread(thread.id, ...)` loop with a lock-free snapshot pass:
    - For each `thread` in `toRefresh`:
      - Read `let current = await hub.readSnapshot(thread.id, { locked: false })`.
      - Check `const slug = await discoverSlug(current, hub)`. If `slug` is truthy:
        - Call `const persisted = await views.recordSlug(hub, structuredClone(current), slug)`.
        - If `persisted`, re-read `current = await hub.readSnapshot(thread.id, { locked: false })`; otherwise (lock was held and persistence was deferred) use `current = { ...current, slug }`.
      - Compute `const planStatus = current.slug ? await views.currentStatus(hub, current) : null`.
      - Return `{ ...thread, ...current, _planStatus: planStatus }`.
  - Call `remotePlan.refresh(hub, thread)` for each thread in `all` as before.
  - Build `byId = new Map(all.map((t) => [t.id, t]))`, and map only the threads whose `id` is in `selected` (preserving `selected` order) into the existing lean or full projection.

### 3. Scoped, cached, minimal-field, cooperative-yield reads (`viewer/app/assistant-actions.js`, `viewer/app/packages.js`)

- **`viewer/app/packages.js`:**
  - In `dispatch()` (`viewer/app/packages.js:79`), update the package coordinator policy's `include` predicate from `t => t.package_of === source.id` to `t => t.package_of === source.id && ownedHere(t)` so snapshot and post-chat re-authorization checks reject members that were exported to another machine between reads.
- **`viewer/app/assistant-actions.js`** (`run(hub, input, policy)` for `action === 'threads' || action === 'thread'`, lines 46–65):
  - Define `const readSnap = (id) => hub.readSnapshot ? hub.readSnapshot(id, { locked: false }) : hub.thread(id);` so test doubles exposing only `hub.thread` continue to work.
  - Define `const cleanVal = async (value, field) => policy.clean ? await policy.clean(value, field) : value;` (works seamlessly with both async `policy.clean` from `project-lead-actions.js` and any synchronous test double `policy.clean`, using the single shared 10ms yield budget in `dispatch()`).
  - Define the `include` predicate:
    - For `action === 'threads'`: `(t) => policy.include(t) && (input.archived || !t.archived)`
    - For `action === 'thread'`: `(t) => t.id === input.thread && policy.include(t)`
  - Call `const list = await routes.listThreads(hub, true, { include })`.
  - Fetch snapshots in parallel (`Promise.all`), then process each entry in a `for` loop:
    - Read `const snapshot = await readSnap(summary.id)`.
    - **Re-check authorization on the refreshed snapshot:** if `!policy.include(snapshot)` or (`action === 'threads'` && !input.archived && snapshot.archived), skip this row (handles concurrent handoff/export changing `package_of`, `handed_off`, or `archived` between `listThreads` and `readSnap`).
    - Extract open cards: `const openCards = (snapshot.cards || []).filter((c) => !c.replaced && !c.answered && !c.retracted_at)`.
    - Clean open cards once via `const cleanedCards = await cleanVal(openCards, 'cards')`.
    - Collect needs from `{ id: snapshot.id, cards: cleanedCards }` via `views.addNeeds(needs, { id: snapshot.id, cards: cleanedCards })`.
    - Compute raw status using the discovered slug if `summary.slug` is set while `snapshot.slug` has not yet been persisted (held-lock slug discovery): `const statusTarget = summary.slug && !snapshot.slug ? { ...snapshot, slug: summary.slug } : snapshot; const rawStatus = statusTarget.slug ? await views.currentStatus(hub, statusTarget) : summary.last_status`.
    - **Redact `last_status`:** `const status = policy.clean && typeof rawStatus === 'string' ? ((await policy.clean(rawStatus)) ?? null) : rawStatus` (prevents an outside-project token stored in a remote thread's cached `last_status` from bypassing redaction).
    - Strip only `asides` from `summary` (matching current behavior; keeping `peer_log`, `imported.history`, and `handoff_op` intact) and clean via `const { asides, ...rest } = summary; const visibleSummary = await cleanVal(rest);`.
    - Compute `lead_live = (snapshot.sessions || []).some((s) => s.role === 'lead' && s.live)`.
    - Build `{ row: { ...visibleSummary, last_status: status, lead_live, waiting: ... }, snapshot, cleanedCards }`.
  - For `action === 'threads'`, return `{ threads: entries.map((e) => e.row) }`.
  - For `action === 'thread'`:
    - Find `const entry = entries.find((e) => e.row.id === input.thread)`. If `!entry`, throw `appError(404, 'thread not found')`.
    - Reuse `entry.snapshot` and `entry.cleanedCards` (no second disk read or whole-thread clean).
    - Compute `queued` preserving exact session-name and queue-key redaction:
      - Collect lead session names: `const leadSessions = (entry.snapshot.sessions || []).filter((s) => s.role === 'lead')`.
      - Build a small object of only lead sessions' queues: for each `[name, queue]` in `Object.entries(entry.snapshot.queues || {})` where `leadSessions.some((s) => s.name === name)`, include `[name]: queue`.
      - If `policy.clean`, clean both the lead session name (`(await policy.clean(name)) !== undefined`) and the lead-only queues object (`const cleanedQueues = (await cleanVal(leadQueues)) || {}`), then flatten `Object.values(cleanedQueues).flatMap((q) => Array.isArray(q) ? q.map((e) => e?.text).filter((t) => t !== undefined) : [])`. Otherwise flatten `Object.values(leadQueues).flatMap((q) => q.map((e) => e.text))`.
    - Compute `recent`:
      - Call `const chat = await hub.chat(input.thread)`.
      - **Re-check authorization on the snapshot that supplied the transcript:** if `chat?.thread && !policy.include(chat.thread)`, throw `appError(404, 'thread not found')` (also rejects a package member exported between `policy.target` and `hub.chat` because `packages.js` `include` checks `ownedHere`).
      - Filter to `const relevant = chat.items.filter((item) => ['human', 'assistant', 'context'].includes(item.type))`.
      - If `policy.cleanChat`: iterate `i` from `relevant.length - 1` down to `0` while `recent.length < 30`: call `const cleaned = await policy.cleanChat([relevant[i]])` (which shares `dispatch()`'s 10ms cooperative yield budget); if `Array.isArray(cleaned) && cleaned.length === 1 && ['human', 'assistant', 'context'].includes(cleaned[0]?.type)`, push `cleaned[0]`. Reverse `recent` at the end.
      - Otherwise `const recent = relevant.slice(-30)`.
    - Return `{ ...entry.row, cards: entry.cleanedCards, queued, recent }`.

### 4. Lock-free `chat()` reads, parallel transcript reads, and ended-session TTL revalidation (`viewer/app/chat.js`)

- Export `chatWithSnapshot(hub, id)` from `viewer/app/chat.js` returning `{ result, thread }` (where `thread` is the exact raw snapshot assembled by `chatWithSnapshot`), and keep `chat(hub, id)` returning `(await chatWithSnapshot(hub, id)).result` so direct callers (`asides.js`, `app-chat.test.js`) keep their exact return shape.
- In `chatWithSnapshot(hub, id)` (`viewer/app/chat.js:129-172`):
  - Read `let thread = await hub.readSnapshot(id, { locked: false })`.
  - Check `const slug = await views.discoverSlug(thread, hub)`. If `slug` is truthy:
    - Call `const persisted = await views.recordSlug(hub, structuredClone(thread), slug)`.
    - If `persisted`, re-read `thread = await hub.readSnapshot(id, { locked: false })`; otherwise use `thread = { ...thread, slug }`.
  - Replace the sequential `for ... await sessionChatItems(...)` loop with `Promise.all`:
    `const perSession = await Promise.all(thread.sessions.filter((item) => item.role === 'lead').map((session) => sessionChatItems(hub, thread, session)));`
    `const items = perSession.flat();`
  - Read `parent` with `hub.readSnapshot(thread.parent, { locked: false }).catch(() => null)`.
  - Compute `planStatus` with `await views.currentStatus(hub, thread)` instead of `views.readStatusLocked(hub, thread)` (since `chat()` no longer holds `withThread(id)`).
- In `sessionChatItems(hub, thread, session)` (`viewer/app/chat.js:45-74`):
  - Track the last successful machine-check timestamp for explicitly ended sessions in a module-level `WeakMap` (`endedCheckedAt = new WeakMap()`, keyed by the cache entry object) with `const ENDED_REVALIDATE_MS = 30_000`. This keeps `Object.keys(entry)` on `hub.transcripts` entries unchanged.
  - Define `const ended = session.live === false && Boolean(session.ended_at)`.
  - Before calling `hub.call(thread.machine, ...)`: if `ended`, check `const entry = store.get(key)`. If `entry && entry.parsedKey === parsedKey && endedCheckedAt.has(entry) && (now() - endedCheckedAt.get(entry)) < ENDED_REVALIDATE_MS`, update `entry.lastRead = now()` and return `entry.parsed` immediately without contacting the machine service.
  - Whenever a machine read succeeds for an `ended` session (`result?.unchanged` matching `current` or `result?.data` stored into `store`), record `endedCheckedAt.set(storedEntry, now())`. Do not set it on failed or empty fallback reads.

### 5. User-guide `Source:` citation maintenance (`docs/guide/threads.md`, `docs/guide/sudo.md`, `docs/guide/projects-and-tools.md`, `docs/guide/pull-requests.md`)

- Per `CONTRIBUTING.md`, update any shifted `Source:` line citations in `docs/guide/threads.md` (`viewer/app/routes.js`), `docs/guide/sudo.md` (`viewer/app/chat.js`), `docs/guide/projects-and-tools.md` (`viewer/app/assistant-actions.js`), and `docs/guide/pull-requests.md` (`viewer/app/hub.js`) to match the post-edit line numbers.

### Non-goals

- Do not change `POST /threads/:id/messages` lock semantics or `projectLead.message()` startup return contract (`{ queued: true }` / `{ queued: true, start_error }`).
- Do not change `machine/service.js` tmux/preflight behavior or `inRepoQueue` serialization.
- Do not change Project Lead archiving rules or UI layout.
- Do not weaken any cross-project privacy boundary.

### Edge Cases & Boundaries

- **Empty `forbidden` or `outsideUrls`:** `forbiddenList` / `outsideUrlList` are empty arrays; `containsOutside` returns `false` without scanning.
- **Legacy `"/"` `pr_url`:** `"/".replace(/\/$/, '')` stays in `outsideUrlList` as `""`, preserving exact `containsUrl` matching.
- **Large `peer_log` messages:** literal `String.prototype.includes` has zero regex compilation cost.
- **Package threads with `listThreads(..., { include })`:** member threads of any selected package are included in `toRefresh` before building `byId`, so `package.items` matches unfiltered `listThreads`.
- **Concurrent handoff changing `package_of` or `worktree`:** `assistant-actions.js` re-checks `policy.include(snapshot)` after `readSnap`; `views.recordSlug` revalidates `primaryRepo(thread).worktree === primaryRepo(snapshot).worktree` under `withThread`.
- **Legacy provider migration:** `readSnapshot(id, { locked: false })` acquires `withThread` only when migration is needed, preventing concurrent save overwrites while keeping normal reads lock-free.
- **Ended session transcript TTL:** only sessions with `session.live === false && Boolean(session.ended_at)` use the 30s TTL; after 30s (or on `parsedKey` change, cache prune, or prior read failure) the hub revalidates with the machine so late-arriving turns are never lost indefinitely.
- **Test double compatibility:** `assistant-actions.js` falls back to `hub.thread(id)` when `hub.readSnapshot` is absent (`viewer/test/assistant.test.js:364`).
- **Existing snapshot lock test:** update `viewer/test/app-snapshot.test.js:114` from asserting that `list` waits on `withThread('alpha')` to asserting that `list` returns immediately from snapshots without blocking on an in-flight `withThread('alpha')`.

### Validation

Targeted unit tests (all must pass):

```bash
node --test viewer/test/project-lead.test.js viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-thread-list.test.js viewer/test/app-snapshot.test.js viewer/test/app-handoff.test.js viewer/test/app-packages.test.js machine/test/name-guard.test.js
```

New and updated tests to include:
1. **`viewer/test/project-lead.test.js`:**
   - Redaction equivalence & edge cases: empty outside sets, URL boundary cases (`pull/1` vs `pull/10`, `pull/1/files`, trailing `/`, sentence-ending `.`), large `peer_log` strings, and a remote thread whose cached `last_status` contains an outside-project token (redacted to `null`).
   - `action: 'thread'` excludes unrelated project threads from per-thread snapshot refresh (`hub.readSnapshot` / `hub.thread`) and chat assembly (`hub.chat`) after initial `allThreads()` enumeration, redacts queue keys/session names and queue texts, filters `tool` items before the tail loop, returns 30 surviving `human`/`assistant`/`context` items even when some recent items are redacted, preserves in-project `peer_log` and `imported.history` text while redacting outside entries, and rejects if `chat.thread` no longer satisfies `policy.include`.
   - Large project `action: 'threads'` / `action: 'thread'` read (many threads, large `peer_log`, `imported.history`, and `handoff_op.carried.history` entries, many forbidden strings) runs concurrently with an unrelated `GET /api/threads?view=list` poll without blocking the poll behind the full scan.
   - Package `action: 'thread'` returns up-to-date sibling `package.items` states (including members referenced by `package.items[].thread` even if `package_of` is missing/changed) and rejects a thread whose refreshed or post-chat snapshot no longer satisfies `policy.include` (including an exported/away member).
   - Both `GET /api/threads?view=list` and `GET /api/threads/:id/chat` return immediately while a Project Lead's `POST /threads/:id/messages` is blocked in a slow machine startup, `chat()` still returns `export` and public `handoff_op` fields from one consistent snapshot, and a scoped Project Lead read on a locked thread with a newly discovered slug returns its on-disk `last_status`.
2. **`viewer/test/app-snapshot.test.js`:**
   - Update line 114 test to verify `list` does not block on an in-flight `withThread('alpha')` and still persists legacy provider migration safely under the lock.
   - Verify `list` returns immediately with the newly discovered slug and changed on-disk `PLAN.md` status even while `withThread` is held on that thread, and persists both once the lock is released.
   - Verify `recordSlug` does not save a slug if the thread's worktree changed before the lock was acquired.
3. **`viewer/test/app-handoff.test.js`:**
   - Update line 373–381 test (`chat holds the thread lock through assembly...`) to assert the new lock-free concurrency contract: `hub.withThread(id, ...)` can run concurrently while `hub.chat(id)` is paused in transcript assembly, and `hub.chat(id)` derives `export` and `handoff_op` consistently from the same snapshot.
   - Add tests gating a transcript read while a handoff op starts (`runningHandoffOps` becomes active mid-read) or while a captured saved `handoff_op` finishes or is cancelled, verifying `Hub.chat` serializes or re-assembles cleanly from one consistent snapshot and that a discarded assembly does not consume the `handoffStatusAt` 60s refresh window.
4. **`viewer/test/app-chat.test.js`:**
   - `chat()` fetches multiple lead sessions in parallel (preserving session order).
   - An explicitly ended lead session (`live: false, ended_at: '...'`) serves polls from cache within the 30s TTL without calling the machine (preserving `Object.keys(entry)`), and revalidates with the machine once 30s elapse (or on `parsedKey` change, cache prune, or prior failed read).

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Rare path: two overlapping lock-free chat polls for the same ended session could complete out of order, letting the older response overwrite the newer cache entry and refresh the 30s TTL. | Requires two slow overlapping polls completing out of order right as a final turn lands on an already-ended session; the 30s TTL bounds staleness to 30 seconds without adding sequence-tracking state to the transcript cache. | review-round-3 |
| Rare path: synchronous `JSON.stringify` in `routes.js:44` (`send`) if a single project accumulates 16+ threads simultaneously carrying ~10 MiB of handoff history each (~160 MiB single JSON response). | Extreme synthetic payload size; `routes.js:44` synchronously serializes all HTTP JSON responses in the server today, and streaming JSON encoding is out of scope of `IDEA.md`. | review-round-5 |
| Rare path: pre-existing `withPeerItems` in `chat.js:119` can take ~173ms synchronously on a synthetic 12,000-item transcript with 150 peer entries. | Pre-existing behavior shared with every browser chat poll; requires an extreme transcript + peer-log size and rewriting `withPeerItems` is outside `IDEA.md`. | review-round-6 |
| Rare path: a held-lock chat read can advertise plan documents using a speculative discovered slug before background `recordSlug` saves it, causing a 404 if clicked during that brief lock window. | Resolves automatically once the thread lock releases and the background save completes. | review-round-6 |
| Rare path: a lock-free chat poll that completes during an advance's preclaim/save window (before `runLocked` sets `runningHandoffOps`) or during a replacement assembly right after `Cancel` as a new advance enters `runLocked` can return pre-advance state (`handoff_op: null`). | Equivalent to polling 1ms before the advance started; the browser composer is already enabled from the prior poll, any sent message still serializes on `withThread`, and the next 2s poll picks up the new state. | review-round-9 |
| Rare path: a package coordinator's `action: 'thread'` read that captures a member snapshot before a concurrent `export` sets `handed_off` returns that pre-export local transcript. | The read was authorized at snapshot time (identical to acquiring `withThread` 1ms before `export` today); subsequent reads immediately see `handed_off` and reject the exported member. | review-round-9 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round N-1:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `hub.chat` still waits on `withThread`, so the Project Lead's own chat page still freezes during lazy startup | upheld | Updated `hub.chat(id)` and `chat.js` to run lock-free with `withTranscriptRead` + `readSnapshot(..., { locked: false })` + `views.currentStatus` (Decision #6, Spec 2 & 4). |
| intent | minor | Precompiled regex adds privacy-critical complexity when pre-built arrays + Spec 3 scoping likely suffice | upheld | Replaced regex compilation with pre-built `forbiddenList` and `outsideUrlList` arrays built once per `dispatch` (Decision #5, Spec 1). |
| intent | minor | Filtered `byId` in `listThreads` used raw `allVisible` for package siblings, skipping slug/status refresh | upheld | Include member threads of any selected package in `toRefresh` before building `byId` (Spec 2). |
| mechanics | blocking | `views.recordSlug` is private in `viewer/app/views.js` | upheld | Export `recordSlug` from `viewer/app/views.js` and add `views.js` to Spec 2 scope. |
| mechanics | blocking | `hub.readSnapshot` outside `withThread` can run legacy provider migration without lock | upheld | Added `readSnapshot(id, { locked = true })`; `{ locked: false }` wraps migration in `this.withThread(id, () => this.thread(id))` (Spec 2). |
| mechanics | blocking | 250-term regex with 8 KiB `peer_log` messages stalls ~1.9s on Node 22 | upheld | Dropped regex compilation in favor of pre-built literal arrays (Decision #5, Spec 1). |
| mechanics | blocking | `policy.include` checked only on initial listing, not on refreshed snapshot (`package_of` race) | upheld | Re-check `policy.include(snapshot)` (and archive filter) after `readSnap` in `assistant-actions.js` (Spec 3). |
| mechanics | blocking | `assistant.test.js:364` lacks `readSnapshot`; `app-snapshot.test.js:114` expects `list` to wait on `withThread` | upheld | Added `hub.readSnapshot ? ... : hub.thread(id)` fallback in Spec 3, updated `app-snapshot.test.js:114` expectation, and added `app-snapshot.test.js` to Validation. |
| mechanics | major | Ended-session cache short-circuit with `lastRead` renewal can miss late-arriving turns indefinitely | upheld | Replaced permanent finality with a 30s TTL revalidation window in a `WeakMap` (`endedCheckedAt`) (Decision #7, Spec 4). |
| mechanics | major | `recordSlug` does not revalidate changed/cleared worktree under `withThread` | upheld | Revalidate `primaryRepo(thread).worktree === primaryRepo(snapshot).worktree` under `withThread` in `recordSlug` (Spec 2). |
| mechanics | minor | Spec 3 queue redaction skipped queue keys/session names; `cleanChat([item])` unwrapping ambiguous | upheld | Specified cleaning lead-only `{ [name]: queue }` plus session name check, and explicit `cleaned.length === 1 && ...` unwrapping in Spec 3. |
| mechanics | minor | Rare path: `"/"` `pr_url` dropped after stripping trailing slash | upheld | Keeping pre-trimmed `outsideUrlList` with `containsTrimmedUrl` preserves `""` from `"/"` automatically (Spec 1). |
| mechanics | minor | Validation omitted `node --test machine/test/name-guard.test.js` | upheld | Added `machine/test/name-guard.test.js` to Validation commands. |

### Round 2 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Spec 1: replaced chunked regex compilation with pre-built `forbiddenList` and `outsideUrlList` arrays built once per `dispatch`, keeping exact `containsUrl` semantics (including `"/"`).
- Spec 2: added `hub.readSnapshot(id, { locked = true })` (acquiring `withThread` only for legacy provider migration when `locked: false`), added `hub.withTranscriptRead` so `hub.chat(id)` runs lock-free, exported `views.recordSlug` with worktree revalidation under lock, and included package member threads in `listThreads` `toRefresh` before building `byId`.
- Spec 3: added `hub.readSnapshot ? ... : hub.thread` fallback, re-checked `policy.include(snapshot)` after `readSnap`, specified lead-queue key/session-name redaction and `cleanChat([item])` unwrapping.
- Spec 4: made `chat()` lock-free (`readSnapshot(..., { locked: false })`, `views.recordSlug`, `views.currentStatus`) and replaced permanent ended-session cache finality with a 30s TTL revalidation `WeakMap`.
- Validation: added `viewer/test/app-snapshot.test.js` and `machine/test/name-guard.test.js`, plus updated/new test cases.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `views.currentStatus` still takes `hub.withThread` when on-disk `PLAN.md` status differs from `last_status`, stalling `listThreads` | upheld | Offload locked persistence in `views.currentStatus`, `views.recordSlug`, and `readSnapshot` to deduplicated background tasks when `hub.isThreadLocked(id)` is true (Decision #8, Spec 2). |
| intent | minor | `hub.chat` wrapper's second `this.readSnapshot(id)` kept default `locked = true` | upheld | Preserved `Hub.chat(id)` wrapper and updated its `this.readSnapshot(id)` to `{ locked: false }` (Spec 2). |
| mechanics | blocking | Spec 3 writes raw `last_status` over the cleaned summary, leaking outside-project tokens cached on remote threads | upheld | Redact `rawStatus` through `policy.clean` before writing `last_status` and added remote cached-status test (Spec 3, Validation). |
| mechanics | blocking | Spec 2's direct delegation from `Hub.chat` dropped export eligibility, public `handoff_op`, `remotePlan.refresh`, and `refreshHandoffStatus` | upheld | Preserved the full `Hub.chat(id)` wrapper, changing only `withChatThread` → `withTranscriptRead` and `readSnapshot(id)` → `readSnapshot(id, { locked: false })` (Spec 2). |
| mechanics | blocking | Spec 3 still deep-cleaned `peer_log` on every selected row without bounding the synchronous scan | upheld | Omitted `peer_log` from `action: 'threads'` rows, added 10ms `setImmediate` cooperative yielding across row/`peer_log`/`recent` cleaning loops, and added concurrent-poll validation test (Decision #9, Spec 3, Validation). |
| mechanics | blocking | `listThreads` still waited on a busy thread whenever `discoverSlug` or `currentStatus` triggered a write | upheld | Added `hub.isThreadLocked(id)` + `scheduleBackground`; when locked, `recordSlug`, `currentStatus`, and `readSnapshot` return fresh values immediately and persist in background (Decision #8, Spec 2, Validation). |
| mechanics | minor | Filtered package refresh followed `package_of`, while `itemStates` follows `package.items[].thread` IDs | upheld | Include both `package_of === pkg.id` and `pkg.package.items[].thread` IDs in `toRefresh` (Spec 2, Validation). |
| mechanics | minor | Rare path: overlapping lock-free chat polls can complete out of order and overwrite a newer transcript cache entry + 30s TTL | upheld | Added monotonic per-key `seq` guard in `viewer/app/chat.js` so older responses never overwrite newer cache entries or refresh TTL, plus reverse-order test (Spec 4, Validation). |
| mechanics | minor | Edits shift lines cited by `docs/guide/threads.md:45` and `docs/guide/sudo.md:23` | upheld | Added Spec 5 to update shifted `Source:` citations in both guide files. |

### Round 3 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Spec 2: added `hub.isThreadLocked(id)` and deduplicated `hub.scheduleBackground(key, id, op)`; `readSnapshot(..., { locked: false })`, `views.recordSlug`, and `views.currentStatus` now return fresh read values immediately and persist in background when the thread lock is held (and persist synchronously when unlocked); preserved the full `Hub.chat(id)` wrapper (export, `handoff_op`, `remotePlan.refresh`, `refreshHandoffStatus`) with `withTranscriptRead` and `readSnapshot(id, { locked: false })`; included `pkg.package.items[].thread` IDs in `listThreads` `toRefresh`.
- Spec 3: redacted `last_status` through `policy.clean`; omitted `peer_log` from `action: 'threads'` rows while keeping cleaned `peer_log` on `action: 'thread'`; added ~10ms `setImmediate` cooperative yielding across row, `peer_log`, and `recent` cleaning loops.
- Spec 4: added monotonic per-key sequence guard in `sessionChatItems` so out-of-order overlapping polls cannot overwrite a newer cache entry or refresh its 30s TTL.
- Spec 5: added `Source:` line citation updates for `docs/guide/threads.md` and `docs/guide/sudo.md`.
- Validation: added tests for remote cached `last_status` redaction, concurrent large-project read + unrelated list poll, held-lock slug/status refresh, `package.items[].thread` refresh, `Hub.chat` wrapper fields, and reverse-order transcript polls.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Per-key `seq` guard in Spec 4 over-engineers a Round 2 `Rare path:` finding | upheld | Dropped per-key `seq` guard and its test from Spec 4/Validation; recorded in Accepted Risks. |
| intent | minor | Decision #9 omitting `peer_log` from `action: 'threads'` rows narrowed Project Lead output without noting a trade-off | upheld | Kept `peer_log` on both `action: 'threads'` and `action: 'thread'` rows, cleaned entry-by-entry with 10ms `setImmediate` yields (Decision #9, Spec 3). |
| mechanics | blocking | Lock-free `Hub.chat` contradicts `viewer/test/app-handoff.test.js:373-381` (asserts mutation waits for transcript assembly) | upheld | Updated Validation to include `viewer/test/app-handoff.test.js` and update lines 373–381 to assert the lock-free concurrency contract. |
| mechanics | blocking | Lean rows still carry `imported.history` (up to 2,000 × 20 KiB) and open-card arrays were cleaned synchronously without yielding | upheld | Stripped `imported.history` from lean summary cleaning (already surfaced via `hub.chat` → `recent`) and added 10ms `setImmediate` yielding inside open-card and `peer_log` loops (Decision #9, Spec 3, Validation). |
| mechanics | blocking | Rare path: package coordinator `policy.include` checked before `hub.chat` could miss a concurrent `package_of` change before transcript read | upheld | Added `if (chat?.thread && !policy.include(chat.thread)) throw appError(404, 'thread not found')` right after `hub.chat(input.thread)` (Spec 3, Validation). |
| mechanics | minor | Held-lock slug discovery returns `summary.slug`, but `assistant-actions.js`'s `readSnap` still lacks persisted `slug` and falls back to stale `summary.last_status` | upheld | Pass `{ ...snapshot, slug: summary.slug }` to `views.currentStatus` when `summary.slug && !snapshot.slug` (Spec 3, Validation). |
| mechanics | minor | `Hub.chat` wrapper read a second snapshot after `chat.chat`, risking mixed `handed_off` / `handoff_op` state | upheld | Reuse the same snapshot assembled by `chat.chat` inside `Hub.chat` instead of a second `readSnapshot` call (Spec 2, Validation). |
| mechanics | minor | Per-hub transcript `seq` map retained keys after `pruneTranscripts` | upheld | Resolved by dropping the per-key `seq` guard per Intent minor #1. |
| mechanics | minor | Spec 5 omitted shifted `Source:` citations in `docs/guide/projects-and-tools.md:31` and `docs/guide/pull-requests.md:43` | upheld | Added both guide files to Spec 5. |

### Round 4 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Spec 2: `Hub.chat(id)` reuses the single snapshot assembled by `chat.chat(this, id)` instead of a second `readSnapshot` call.
- Spec 3: stripped `imported.history` from lean summary cleaning; kept `peer_log` on both `action: 'threads'` and `action: 'thread'` rows; added 10ms `setImmediate` yielding across open cards, `peer_log`, rows, and `recent`; passed `{ ...snapshot, slug: summary.slug }` to `views.currentStatus` on held-lock slug discovery; re-checked `policy.include(chat.thread)` right after `hub.chat(input.thread)`.
- Spec 4 & Accepted Risks: removed the per-key transcript `seq` guard and moved out-of-order overlapping poll cache replacement to Accepted Risks.
- Spec 5: added `docs/guide/projects-and-tools.md` and `docs/guide/pull-requests.md` `Source:` citation updates.
- Validation: added `viewer/test/app-handoff.test.js` (updating lines 373–381 to the lock-free contract) and tests for `imported.history` concurrent poll, held-lock scoped `last_status`, and `chat.thread` re-authorization.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Stripping `imported.history` from scoped rows drops carried pre-import history (not surfaced in `hub.chat` → `recent`) | upheld | Kept `imported.history` intact and moved cooperative 10ms `setImmediate` yielding into `policy.cleanAsync` (Decision #9, Spec 1 & 3). |
| mechanics | major | Removing `imported.history` removes the only copy scoped actions return on newly imported threads | upheld | Kept `imported.history` intact and yielded cooperatively inside `policy.cleanAsync` (Decision #9, Spec 1 & 3). |
| mechanics | blocking | `handoff_op.carried.history` remained inside synchronous `policy.clean(rest)` and could still stall polls | upheld | Cooperative 10ms `setImmediate` yielding inside `policy.cleanAsync` covers all nested arrays/objects including `handoff_op.carried.history`, `imported.history`, `peer_log`, and `cards` (Spec 1 & 3, Validation). |
| mechanics | blocking | Returning `{ result, thread }` from `chat.chat()` would break direct callers (`asides.js`, `app-chat.test.js`) | upheld | Added `chatWithSnapshot(hub, id)` returning `{ result, thread }` for `Hub.chat(id)` while keeping `chat(hub, id)`'s return shape unchanged (Spec 2 & 4). |
| mechanics | blocking | Post-chat `policy.include` check for package coordinator missed local ownership (`ownedHere`) if member was exported between reads | upheld | Updated `viewer/app/packages.js:79` `include` to `t => t.package_of === source.id && ownedHere(t)` and added `app-packages.test.js` to Validation (Spec 3, Validation). |

### Round 5 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:**
- Spec 1 & 3: added `policy.cleanAsync(value, field)` in `viewer/app/project-lead-actions.js` yielding via `setImmediate` every ~10ms during array/object traversal; kept all lean summary fields intact (`imported.history`, `peer_log`, `handoff_op.carried.history`) so no Project Lead/assistant/package data is dropped and no nested array can block the event loop.
- Spec 2 & 4: exported `chatWithSnapshot(hub, id)` returning `{ result, thread }` for `Hub.chat(id)` while preserving `chat(hub, id)`'s exact return shape for direct callers (`asides.js`, `app-chat.test.js`).
- Spec 3: updated `viewer/app/packages.js:79` `include` to require `ownedHere(t)` so snapshot and post-chat authorization checks reject exported/away package members.
- Validation: added `viewer/test/app-packages.test.js` and updated concurrent-poll and exported-member test expectations.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Keeping both sync `clean` and async `cleanAsync` duplicates privacy-critical rules when all callers are already async | upheld | Replaced duplicate walks with one `async function clean` in `project-lead-actions.js` awaited by all callers (Decision #9, Spec 1 & 3). |
| intent | minor | Separate `yieldIfNeeded` timer in `assistant-actions.js` duplicates `cleanAsync`'s yielding | upheld | Dropped `yieldIfNeeded` in `assistant-actions.js`; `await policy.cleanChat([relevant[i]])` shares `dispatch()`'s yield timer (Spec 3). |
| mechanics | blocking | Synchronous `JSON.stringify` in `routes.js:44` took ~420ms on 16 synthetic 10 MiB handoff-history rows (~160 MiB response) | accepted-risk | Rare path: requires 16+ threads in one project each carrying ~10 MiB handoff history simultaneously; `routes.js:44` `send()` synchronously serializes every endpoint today and streaming JSON is out of scope of `IDEA.md`. Moved to Accepted Risks. |
| mechanics | blocking | `sliceStart` yield budget lifetime across rows was unspecified; resetting per call could starve polls across hundreds of short rows | upheld | Hoisted `let sliceStart = performance.now()` once per `dispatch()` call so every `await clean(...)` across all rows shares the same 10ms yield budget (Spec 1 & 3). |
| mechanics | minor | Deferred `readStatusLocked` could persist a status for a speculative slug that deferred `recordSlug` rejected when `target_pr` appeared | upheld | In `views.js` `readStatusLocked` (`!mutable`), return `record.last_status || null` without saving if `record.target_pr || !record.slug` (Spec 2). |
| mechanics | minor | Validation wording "`action: 'thread'` does not read unrelated threads" conflicted with `allThreads()` cold-cache enumeration | upheld | Clarified Validation to assert unrelated threads are excluded from per-thread snapshot refresh and chat assembly after `allThreads()` enumeration. |

### Round 6 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 5:**
- Spec 1 & 3: replaced duplicate sync/async cleaners with a single `async function clean(value, field)` in `project-lead-actions.js` sharing one `let sliceStart = performance.now()` timer across the entire `dispatch()` call; removed the duplicate `yieldIfNeeded` helper from `assistant-actions.js`.
- Spec 2: added `record.target_pr || !record.slug` guard in `views.js` `readStatusLocked` (`!mutable`) so deferred status writes cannot save a status for a rejected speculative slug.
- Accepted Risks: recorded synchronous `JSON.stringify` on extreme ~160 MiB synthetic handoff-history payloads (`routes.js:44`).
- Validation: clarified `action: 'thread'` test assertion to exclude unrelated threads from per-thread snapshot refresh and chat assembly after `allThreads()`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `readStatusLocked` guard `record.target_pr \|\| !record.slug` freezes status on an established plan that later receives `target_pr` via permit approval | upheld | Narrowed guard to `!record.slug` only so established plans with `target_pr` keep updating status while rejected speculative slugs are still skipped (Spec 2). |
| intent | minor | `cleanGroups`/`cleanItems` in `project-lead-actions.js` are synchronous arrow functions and need `async` + `await` for async `clean` | upheld | Specified making `cleanGroups`/`cleanItems` `async` with `Promise.all` awaiting each `clean(...)` call before `?? '[redacted]'` and spreads (Spec 1). |
| mechanics | blocking | Pre-existing `withPeerItems` in `chat.js:119` took ~173ms on a synthetic 12,000-item transcript with 150 peer entries | accepted-risk | Pre-existing behavior shared with every browser chat poll; extreme synthetic size and rewriting `withPeerItems` is outside `IDEA.md`. Recorded in Accepted Risks. |
| mechanics | minor | Board cleaners `cleanGroups`/`cleanItems` need `async` + `Promise.all` awaiting each `clean(...)` call | upheld | Same fix as Intent minor #1 (Spec 1). |
| mechanics | minor | `readStatusLocked` guard suppresses refresh for an established plan after permit approval sets `target_pr` | upheld | Same fix as Intent major #1 (Spec 2). |
| mechanics | minor | Held-lock chat read can advertise plan documents with a speculative slug before background `recordSlug` saves it (brief 404 window) | accepted-risk | Rare path; resolves as soon as the thread lock releases and background save completes. Recorded in Accepted Risks. |
| mechanics | minor | Lock-free `Hub.chat` can expose a saved `handoff_op` while an import/advance/undo is actively running under `withThread` | upheld | Suppress `result.thread.handoff_op` (`null`) in `Hub.chat` when `this.isThreadLocked(id)` is true (Spec 2). |

### Round 7 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 6:**
- Spec 1: explicitly updated `cleanGroups` and `cleanItems` in `project-lead-actions.js` to `async` helpers using `Promise.all` and awaiting each `clean(...)` call before `?? '[redacted]'` and spreads.
- Spec 2: narrowed `views.js` `readStatusLocked` guard from `record.target_pr || !record.slug` to `!record.slug` only; suppressed `result.thread.handoff_op` in `Hub.chat` while `this.isThreadLocked(id)` is true.
- Accepted Risks: recorded pre-existing `withPeerItems` (~173ms on synthetic 12,000-item + 150-peer-entry probe) and the brief held-lock speculative-slug document link window.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Setting `handoff_op = null` whenever `isThreadLocked(id)` is true hides Retry/Cancel on a genuinely failed handoff when an unrelated lock holder (e.g. lead wake-up) runs | upheld | Replaced `isThreadLocked` suppression with `runningHandoffOps.has(id)` serialization + lock-free post-read recheck only when `thread.handoff_op` is present (Spec 2). |
| mechanics | blocking | Setting `handoff_op = null` during an active import/advance falsely unfreezes the browser composer (`thread.js:304,610`) while the handoff holds `withThread` | upheld | When `this.runningHandoffOps.has(id)` is true, run `Hub.chat` under `this.withChatThread(id, assemble)` so active handoff ops keep their existing serialized behavior without exposing a fake `null` `handoff_op` (Spec 2). |
| mechanics | minor | A lock-free chat poll can capture `handoff_op`, pause on transcript read, and resume after the op succeeds, returning stale Retry/Cancel controls | upheld | When lock-free `assemble` sees `snapshot.thread.handoff_op` and `!runningHandoffOps.has(id)`, re-read `threadSnapshot(id)` and re-run `assemble` if `handoff_op` is now gone, or re-project from `latest.handoff_op` if still present (Spec 2). |

### Round 8 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 7:**
- Spec 2 (`Hub.chat`): replaced `isThreadLocked` `handoff_op = null` suppression with `this.runningHandoffOps.has(id)` serialization (`withChatThread` during active handoff ops, lock-free `withTranscriptRead` otherwise), plus a post-read `threadSnapshot` recheck only when a lock-free read saw `thread.handoff_op`, and moved `handoffStatusAt` timestamp updates after the final `snapshot` so `assemble` is side-effect-free.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Patching `result.thread.handoff_op` from `latest.handoff_op` mixes `export` from `assemble` with `handoff_op` from `latest` | upheld | Replaced partial patching with a full `withTranscriptRead(id, assemble)` re-run when `latest.handoff_op` changed, keeping `export` and `handoff_op` from one consistent snapshot (Spec 2). |
| intent | minor | Dropping the post-read recheck would be simpler since the browser polls every 2s | declined | Mechanics blocking finding showed a post-read `runningHandoffOps.has(id)` check is required when an op starts during transcript I/O; keeping the tiny `handoff_op` branch also prevents stale Retry/Cancel controls on threads with a saved op without adding any overhead to normal threads. |
| mechanics | blocking | A poll that snapshots before a handoff op saves and resumes after the op starts has a falsy `snapshot.thread.handoff_op` and skips the post-read check | upheld | Check `if (this.runningHandoffOps.has(id))` unconditionally right after `assemble` returns (even when `snapshot.thread.handoff_op` is falsy) and re-run under `withChatThread(id, assemble)` (Spec 2). |
| mechanics | minor | A Retry can start while `await this.threadSnapshot(id)` is pending, after the `runningHandoffOps` check | upheld | Re-check `if (this.runningHandoffOps.has(id))` after `await this.threadSnapshot(id)` and re-run under `withChatThread(id, assemble)` (Spec 2). |
| mechanics | minor | Validation did not cover the new `Hub.chat` handoff branches (start/finish/cancel mid-transcript-read and `handoffStatusAt` not consumed by discarded assembly) | upheld | Added gated transcript-read tests for handoff start, finish, cancel, and `handoffStatusAt` to `viewer/test/app-handoff.test.js` in Validation. |

### Round 9 — 2026-12-02

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 8:**
- Spec 2 (`Hub.chat`): check `if (this.runningHandoffOps.has(id))` unconditionally after `assemble` (covering a handoff starting mid-transcript-read even when `snapshot.thread.handoff_op` was falsy), re-check `this.runningHandoffOps.has(id)` after `await this.threadSnapshot(id)`, and re-run `assemble` instead of patching `result.thread.handoff_op` when `latest.handoff_op` changed so `export` and `handoff_op` always come from one consistent snapshot.
- Validation (`viewer/test/app-handoff.test.js`): added gated transcript-read tests for handoff start, finish, cancel, and `handoffStatusAt` window preservation on discarded assemblies.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | — | No findings | — | — |
| mechanics | blocking | `runningHandoffOps` misses an advance's preclaim/save window before `runLocked` | accepted-risk | Rare path: pre-advance state matches polling 1ms earlier; any message queues on `withThread` and the next 2s poll updates. Recorded in Accepted Risks. |
| mechanics | blocking | Replacement assembly after `Cancel` has no second post-read `runningHandoffOps` check if a new advance enters `runLocked` mid-reassembly | accepted-risk | Rare path: requires `Cancel` followed immediately by a new `Advance` entering `runLocked` during the replacement assembly; messages still serialize on `withThread`. Recorded in Accepted Risks. |
| mechanics | minor | Validation finish test wording did not specify starting from a snapshot that captured a saved `handoff_op` | upheld | Clarified Validation item 3 (`viewer/test/app-handoff.test.js`) to specify gating while a captured saved `handoff_op` finishes or is cancelled. |
| mechanics | blocking | Package coordinator post-chat authorization can accept a member whose `export` sets `handed_off` after the chat snapshot was captured | accepted-risk | Rare path: read was authorized at snapshot time and returns only the pre-export local transcript (same as acquiring `withThread` 1ms before `export`); subsequent reads reject it. Recorded in Accepted Risks. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Lock-free reads, background persistence, and parallel/TTL chat (Spec 2 & 4, tricky) | `viewer/app/hub.js`, `viewer/app/views.js`, `viewer/app/routes.js`, `viewer/app/chat.js`, `viewer/test/app-snapshot.test.js`, `viewer/test/app-handoff.test.js`, `viewer/test/app-chat.test.js`, `viewer/test/app-thread-list.test.js` | standard / gpt-6.1-terra | `wc-2c7fde8ed5bd-worker-2` | `node --test viewer/test/app-snapshot.test.js viewer/test/app-handoff.test.js viewer/test/app-chat.test.js viewer/test/app-thread-list.test.js viewer/test/app-packages.test.js machine/test/name-guard.test.js` | done |
| T2 | Pre-built async redaction and scoped Project Lead / package reads (Spec 1 & 3, tricky) | `viewer/app/project-lead-actions.js`, `viewer/app/assistant-actions.js`, `viewer/app/packages.js`, `viewer/test/project-lead.test.js`, `viewer/test/assistant.test.js`, `viewer/test/app-packages.test.js` | standard / gpt-6.1-terra | `wc-2c7fde8ed5bd-worker-3` | `node --test viewer/test/project-lead.test.js viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-thread-list.test.js viewer/test/app-snapshot.test.js viewer/test/app-handoff.test.js viewer/test/app-packages.test.js machine/test/name-guard.test.js` | done |
| T3 | Update shifted `Source:` line citations in `docs/guide/` (Spec 5, tricky) | `docs/guide/threads.md`, `docs/guide/sudo.md`, `docs/guide/projects-and-tools.md`, `docs/guide/pull-requests.md` | light / gpt-6-luna | `wc-2c7fde8ed5bd-worker-4` | Script verification of remapped `Source:` lines against merge-base | done |

## Log

- 2026-12-02: IDEA.md confirmed; PLAN.md created with all technical defaults logged and moved straight to `ready-for-review` (no open user decisions, no overlaps with other active leads).
- 2026-12-02: Round 1 triaged (13 upheld, 0 declined/downgraded); Spec revised for Round 2.
- 2026-12-02: Round 2 triaged (9 upheld, 0 declined/downgraded); Spec revised for Round 3.
- 2026-12-02: Round 3 triaged (9 upheld, 0 declined/downgraded; out-of-order transcript poll moved to Accepted Risks); Spec revised and paused at the 3-round review budget for user choice.
- 2026-12-02: User chose to keep the full fix and run the check (budget reset); launching Round 4.
- 2026-12-02: Round 4 triaged (5 upheld, 0 declined/downgraded); Spec revised with `policy.cleanAsync`, `chatWithSnapshot`, and `packages.js` `ownedHere` check for Round 5.
- 2026-12-02: Round 5 triaged (5 upheld, 1 rare-path accepted-risk); unified single async `clean` with shared `sliceStart`, guarded `readStatusLocked`, and revised for Round 6.
- 2026-12-02: Round 6 triaged (5 upheld, 2 rare-path accepted-risks); Spec revised and paused at the 3-round review budget for user choice.
- 2026-12-02: User chose to run the check on the updated plan (budget reset); launching Round 7.
- 2026-12-02: Round 7 triaged (3 upheld, 0 declined/downgraded); replaced `Hub.chat` `isThreadLocked` `handoff_op` suppression with `runningHandoffOps` serialization + post-read `handoff_op` recheck for Round 8.
- 2026-12-02: Round 8 triaged (4 upheld, 1 minor declined); tightened `Hub.chat` post-read `runningHandoffOps` checks, removed partial snapshot patching, and added `app-handoff.test.js` branch tests for Round 9.
- 2026-12-03: Round 9 clean (0 blocking/major upheld; 1 minor upheld and resolved in Validation, 3 rare-path accepted-risks recorded). Added Spec Mermaid diagram and set `status: approved`.
- 2026-12-03 — T1 attempt 1 (`wc-2c7fde8ed5bd-worker`) stopped on fails-twice guardrail (3 test-setup assertions in `app-snapshot.test.js` and `app-handoff.test.js`); stopped and restarted as `wc-2c7fde8ed5bd-worker-2` on sharpened brief.
- 2026-12-03 — T1 accepted (band: self): lock-free snapshots, background persistence, consistent Hub.chat handoff recheck, and parallel/TTL chat transcripts merged (125/125 tests pass).
- 2026-12-03 — Choice: T2, `viewer/test/project-lead.test.js`: used an HTTP proxy gate for slow machine startup, preserving the shared machine fixture unchanged.
- 2026-12-03 — Choice: T2, `viewer/test/project-lead.test.js`: used a separate in-process concurrency test for both scoped actions and an HTTP test for the `threads` action to keep the scan observable without changing server files outside the boundary.
- 2026-12-03 — Choice: T2, `viewer/test/project-lead.test.js`: grouped related validation cases into shared tests and reused the existing handoff snapshot consistency test.
- 2026-12-03 — T2 accepted (band: self): pre-built async cooperative redaction, scoped `assistant-actions.js` reads, and `packages.js` `ownedHere` check merged (194/194 tests pass).
- 2026-12-03 — Choice: T3, `docs/guide/threads.md`: the old `viewer/app/routes.js:894` citation named a blank line, so chose HEAD line 921, which invokes `listThreads` for GET thread-list requests.
- 2026-12-03 — T3 accepted (band: self): remapped and verified all four shifted `docs/guide/` `Source:` citations against merge-base `36d36010fa707ba6c8a6d412af6474cf1663c595`.
- 2026-12-03 — All implementation tasks complete; wrote `COMPLETION.md`, set `status: verifying`, and starting verification attempt 1.
