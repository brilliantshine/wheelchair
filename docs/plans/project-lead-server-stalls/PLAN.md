---
slug: project-lead-server-stalls
status: ready-for-review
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

## Spec

### 1. Pre-built cross-project redaction matcher (`viewer/app/project-lead-actions.js`)

- Keep the existing `forbidden` and `outsideUrls` set construction in `dispatch()` (`viewer/app/project-lead-actions.js:33-46`), including the `source.project` exclusion loop.
- Replace the per-call Set-spreading `containsOutside` closure with arrays built **once** per `dispatch()` call:
  - `const forbiddenList = [...forbidden].filter((part) => typeof part === 'string' && part.length >= 8);`
  - `const outsideUrlList = [...outsideUrls].map((url) => url.replace(/\/$/, ''));` (do not drop empty string `""` produced from a `"/"` URL, preserving exact legacy `containsUrl` behavior).
- Update `containsUrl(text, trimmedUrl)` (or keep `containsUrl` accepting a pre-trimmed URL while trimming `text` once per string in `containsOutside`):
  - Compute `const trimmed = value.replace(/\/$/, '')` once per string in `containsOutside(value)` when `outsideUrlList.length > 0`.
  - Check `forbiddenList.some((part) => value.includes(part)) || (outsideUrlList.length > 0 && outsideUrlList.some((url) => containsTrimmedUrl(trimmed, url)))`, where `containsTrimmedUrl(trimmed, url)` searches `trimmed.indexOf(url)` in a loop and returns `true` when `!/^(?:[a-z0-9\/_?#=&%\-]|\.[a-z0-9])/i.test(trimmed.slice(index + url.length))`.
- Keep `clean(value, field)` traversal semantics, `policy.clean`, and `policy.cleanChat` (`(items) => clean(items)`) unchanged.

### 2. Lock-safe snapshot reads, `views.recordSlug` export, and lock-free `routes.listThreads` (`viewer/app/hub.js`, `viewer/app/views.js`, `viewer/app/routes.js`)

- **`viewer/app/hub.js`:**
  - Update `readSnapshot(id, { locked = true } = {})`:
    - Read `const thread = await this.threadSnapshot(id)`.
    - If `!thread.provider && thread.cli && thread.sessions?.length`:
      - When `locked` is `true` (default, caller already holds `withThread`), return `this.thread(id)` as today.
      - When `locked` is `false` (caller does not hold `withThread`), return `this.withThread(id, () => this.thread(id))` so the legacy provider migration re-reads and persists safely under the thread lock.
    - Otherwise return `thread` (read-only snapshot, no lock).
  - Add `withTranscriptRead(id, operation)` on `Hub` that increments/decrements `this.transcriptPending` for `id` (protecting `pruneTranscripts()`) without acquiring `this.withThread(id)`, and update `hub.chat(id)` (`viewer/app/hub.js:403-405`) to use `this.withTranscriptRead(id, () => chat(this, id))`. Keep `withChatThread(id, operation)` intact for existing callers/tests.
- **`viewer/app/views.js`:**
  - Export `recordSlug` from `viewer/app/views.js`.
  - In `recordSlug(hub, snapshot, slug)` (`viewer/app/views.js:64-74`), inside `hub.withThread(snapshot.id, ...)`, revalidate that the discovery inputs still match before saving:
    - Read `const expectedWorktree = primaryRepo(snapshot).worktree`.
    - Under the lock, after `const thread = await hub.thread(snapshot.id)`: if `thread.target_pr || !expectedWorktree || primaryRepo(thread).worktree !== expectedWorktree`, clear `delete snapshot.slug` and return without saving or registering. If `thread.slug`, set `snapshot.slug = thread.slug` and return. Otherwise save `thread.slug = slug` and register the plan as before.
- **`viewer/app/routes.js` (`listThreads(hub, lean = true, options = {})`):**
  - Load `const allVisible = await visible(hub, await hub.allThreads())`.
  - Determine `const selected = typeof options.include === 'function' ? allVisible.filter(options.include) : allVisible`.
  - If any thread in `selected` has `thread.package`, also include its member threads from `allVisible` (`t.package_of === pkg.id`) in `toRefresh` (deduplicated by `id`), so package item states see freshly discovered slugs and plan statuses identical to an unfiltered `listThreads` call. Otherwise `toRefresh = selected`.
  - Compute `machineKeys` for `new Set(toRefresh.map((thread) => thread.machine))`.
  - Replace the unconditional `hub.withThread(thread.id, ...)` loop with a lock-free snapshot pass:
    - For each `thread` in `toRefresh`:
      - Read `let current = await hub.readSnapshot(thread.id, { locked: false })`.
      - Check `const slug = await discoverSlug(current, hub)`. Only if `slug` is truthy, call `await views.recordSlug(hub, structuredClone(current), slug)` and re-read `current = await hub.readSnapshot(thread.id, { locked: false })`.
      - Compute `const planStatus = current.slug ? await views.currentStatus(hub, current) : null`.
      - Return `{ ...thread, ...current, _planStatus: planStatus }`.
  - Call `remotePlan.refresh(hub, thread)` for each thread in `all` as before.
  - Build `byId = new Map(all.map((t) => [t.id, t]))`, and map only the threads whose `id` is in `selected` (preserving `selected` order) into the existing lean or full projection.

### 3. Scoped, cached, minimal-field reads in `viewer/app/assistant-actions.js`

- In `run(hub, input, policy)` for `action === 'threads' || action === 'thread'` (`viewer/app/assistant-actions.js:46-65`):
  - Define `const readSnap = (id) => hub.readSnapshot ? hub.readSnapshot(id, { locked: false }) : hub.thread(id);` so test doubles exposing only `hub.thread` continue to work.
  - Define the `include` predicate:
    - For `action === 'threads'`: `(t) => policy.include(t) && (input.archived || !t.archived)`
    - For `action === 'thread'`: `(t) => t.id === input.thread && policy.include(t)`
  - Call `const list = await routes.listThreads(hub, true, { include })`.
  - For each `summary` in `list`:
    - Read `const snapshot = await readSnap(summary.id)`.
    - **Re-check authorization on the refreshed snapshot:** if `!policy.include(snapshot)` or (`action === 'threads'` && !input.archived && snapshot.archived), return `null` (drop this row; handles concurrent handoff changing `package_of` or archiving between `listThreads` and `readSnap`).
    - Extract open cards: `const openCards = (snapshot.cards || []).filter((c) => !c.replaced && !c.answered && !c.retracted_at)`.
    - Clean open cards once: `const cleanedCards = policy.clean ? policy.clean(openCards, 'cards') : openCards`.
    - Collect needs from `{ id: snapshot.id, cards: cleanedCards }` via `views.addNeeds(needs, { id: snapshot.id, cards: cleanedCards })`.
    - Clean `summary` minus `asides`: `const { asides, ...rest } = summary; const visibleSummary = policy.clean ? policy.clean(rest) : rest;`.
    - Compute `status = snapshot.slug ? await views.currentStatus(hub, snapshot) : summary.last_status`.
    - Compute `lead_live = (snapshot.sessions || []).some((s) => s.role === 'lead' && s.live)`.
    - Return `{ row: { ...visibleSummary, last_status: status, lead_live, waiting: ... }, snapshot, cleanedCards }`.
  - Filter out any `null` entries from the mapped results.
  - For `action === 'threads'`, return `{ threads: entries.map((e) => e.row) }`.
  - For `action === 'thread'`:
    - Find `const entry = entries.find((e) => e.row.id === input.thread)`. If `!entry`, throw `appError(404, 'thread not found')`.
    - Reuse `entry.snapshot` and `entry.cleanedCards` (no second disk read or whole-thread clean).
    - Compute `queued` preserving exact session-name and queue-key redaction:
      - Collect lead session names: `const leadSessions = (entry.snapshot.sessions || []).filter((s) => s.role === 'lead')`.
      - Build a small object of only lead sessions' queues: for each `[name, queue]` in `Object.entries(entry.snapshot.queues || {})` where `leadSessions.some((s) => s.name === name)`, include `[name]: queue`.
      - If `policy.clean`, clean both the lead session name (`policy.clean(name) !== undefined`) and the lead-only queues object (`const cleanedQueues = policy.clean(leadQueues) || {}`), then flatten `Object.values(cleanedQueues).flatMap((q) => Array.isArray(q) ? q.map((e) => e?.text).filter((t) => t !== undefined) : [])`. Without `policy.clean`, flatten `Object.values(leadQueues).flatMap((q) => q.map((e) => e.text))`.
    - Compute `recent`:
      - Call `const chat = await hub.chat(input.thread)`.
      - Filter to `const relevant = chat.items.filter((item) => ['human', 'assistant', 'context'].includes(item.type))`.
      - If `policy.cleanChat`: iterate `i` from `relevant.length - 1` down to `0` while `recent.length < 30`: call `const cleaned = policy.cleanChat([relevant[i]])`; if `Array.isArray(cleaned) && cleaned.length === 1 && ['human', 'assistant', 'context'].includes(cleaned[0]?.type)`, push `cleaned[0]`. Reverse `recent` at the end.
      - Otherwise `const recent = relevant.slice(-30)`.
    - Return `{ ...entry.row, cards: entry.cleanedCards, queued, recent }`.

### 4. Lock-free `chat()` reads, parallel transcript reads, and ended-session TTL revalidation (`viewer/app/chat.js`)

- In `chat(hub, id)` (`viewer/app/chat.js:129-172`):
  - Read `let thread = await hub.readSnapshot(id, { locked: false })`.
  - Check `const slug = await views.discoverSlug(thread, hub)`. Only if `slug` is truthy, call `await views.recordSlug(hub, structuredClone(thread), slug)` and re-read `thread = await hub.readSnapshot(id, { locked: false })`.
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
node --test viewer/test/project-lead.test.js viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-thread-list.test.js viewer/test/app-snapshot.test.js machine/test/name-guard.test.js
```

New and updated tests to include:
1. **`viewer/test/project-lead.test.js`:**
   - Redaction equivalence & edge cases: empty outside sets, URL boundary cases (`pull/1` vs `pull/10`, `pull/1/files`, trailing `/`, sentence-ending `.`), large `peer_log` strings.
   - `action: 'thread'` does not read unrelated project threads, redacts queue keys/session names and queue texts, filters `tool` items before the tail loop, and returns 30 surviving `human`/`assistant`/`context` items even when some recent items are redacted.
   - Package `action: 'thread'` returns up-to-date sibling `package.items` states and rejects a thread whose refreshed snapshot no longer satisfies `policy.include`.
   - Both `GET /api/threads?view=list` and `GET /api/threads/:id/chat` return immediately while a Project Lead's `POST /threads/:id/messages` is blocked in a slow machine startup.
2. **`viewer/test/app-snapshot.test.js`:**
   - Update line 114 test to verify `list` does not block on an in-flight `withThread('alpha')` and still persists legacy provider migration safely under the lock.
   - Verify `recordSlug` does not save a slug if the thread's worktree changed before the lock was acquired.
3. **`viewer/test/app-chat.test.js`:**
   - `chat()` fetches multiple lead sessions in parallel (preserving session order).
   - An explicitly ended lead session (`live: false, ended_at: '...'`) serves polls from cache within the 30s TTL without calling the machine (preserving `Object.keys(entry)`), and revalidates with the machine once 30s elapse (or on `parsedKey` change, cache prune, or prior failed read).

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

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

**Lanes:** pending

**Changed since Round 1:**
- Spec 1: replaced chunked regex compilation with pre-built `forbiddenList` and `outsideUrlList` arrays built once per `dispatch`, keeping exact `containsUrl` semantics (including `"/"`).
- Spec 2: added `hub.readSnapshot(id, { locked = true })` (acquiring `withThread` only for legacy provider migration when `locked: false`), added `hub.withTranscriptRead` so `hub.chat(id)` runs lock-free, exported `views.recordSlug` with worktree revalidation under lock, and included package member threads in `listThreads` `toRefresh` before building `byId`.
- Spec 3: added `hub.readSnapshot ? ... : hub.thread` fallback, re-checked `policy.include(snapshot)` after `readSnap`, specified lead-queue key/session-name redaction and `cleanChat([item])` unwrapping.
- Spec 4: made `chat()` lock-free (`readSnapshot(..., { locked: false })`, `views.recordSlug`, `views.currentStatus`) and replaced permanent ended-session cache finality with a 30s TTL revalidation `WeakMap`.
- Validation: added `viewer/test/app-snapshot.test.js` and `machine/test/name-guard.test.js`, plus updated/new test cases.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-02: IDEA.md confirmed; PLAN.md created with all technical defaults logged and moved straight to `ready-for-review` (no open user decisions, no overlaps with other active leads).
- 2026-12-02: Round 1 triaged (13 upheld, 0 declined/downgraded); Spec revised for Round 2.
