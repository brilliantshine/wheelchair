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

## Spec

### 1. Precompiled cross-project redaction matcher (`viewer/app/project-lead-actions.js`)

- Keep the existing `forbidden` and `outsideUrls` set construction in `dispatch()` (`viewer/app/project-lead-actions.js:33-46`), including the `source.project` exclusion loop.
- Replace the per-call Set-spreading `containsOutside` closure with a precompiled matcher built once per `dispatch()` call:
  - Escape regex metacharacters with `str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')`.
  - **Forbidden terms:** collect unique strings from `forbidden` with `typeof part === 'string' && part.length >= 8`, sort longest-first, and compile into chunked `RegExp`s (chunk size `250`, no `i` flag so matching stays case-sensitive like `String.prototype.includes`). If there are no qualifying terms, the array is empty.
  - **Outside URLs:** collect unique non-empty strings from `outsideUrls` after stripping one trailing slash (`url.replace(/\/$/, '')`), sort longest-first, and compile into chunked `RegExp`s (chunk size `250`, no `i` flag) of the form:
    `(?:<escaped1>|<escaped2>|...)(?!(?:[a-zA-Z0-9/_?#=&%\-]|\.[a-zA-Z0-9]))`
    This matches each URL case-sensitively and rejects matches where the next character continues the URL (ASCII letters case-insensitively), matching the exact boundary rule of `containsUrl` on `text.replace(/\/$/, '')`.
  - `containsOutside(value)`:
    - If `typeof value !== 'string'`, return `false`.
    - If any forbidden regex matches `value`, return `true`.
    - If there are URL regexes, compute `const trimmed = value.replace(/\/$/, '')` and return `true` if any URL regex matches `trimmed`.
    - Otherwise return `false`.
- Keep `clean(value, field)` traversal semantics unchanged:
  - Strings matching `containsOutside` return `undefined`.
  - Arrays filter out closed cards when `field === 'cards'` (`!item.replaced && !item.answered && !item.retracted_at`), recursively clean elements, and drop `undefined`.
  - Objects with `kind` `'reach'` or `'permit'` return the generic redacted object `{ id, kind, text }`.
  - Objects whose `thread`, `thread_id`, `to`, or `text` matches `containsOutside` return `undefined`.
  - Object entries whose key matches `containsOutside` are omitted; remaining values are recursively cleaned and omitted if `undefined`.
- Keep `policy.clean` and `policy.cleanChat` (`(items) => clean(items)`) on the policy object so all callers (including board actions and direct callers) continue to work.

### 2. Lock-free read path and `include` filter in `routes.listThreads` (`viewer/app/routes.js`)

- Update `listThreads(hub, lean = true, options = {})`:
  - Load `allVisible = await visible(hub, await hub.allThreads())`.
  - If `typeof options.include === 'function'`, let `listed = allVisible.filter(options.include)`; otherwise `listed = allVisible`.
  - Compute `machineKeys` only for `new Set(listed.map((thread) => thread.machine))`.
  - Replace the unconditional `hub.withThread(thread.id, ...)` loop with a lock-free snapshot pass matching `views.features(hub)`:
    - For each `thread` in `listed`, read `let current = await hub.readSnapshot(thread.id)` without acquiring `withThread`.
    - Check `const slug = await discoverSlug(current, hub)`. Only if `slug` is truthy, call `await views.recordSlug(hub, structuredClone(current), slug)` (which acquires `withThread` briefly to save the slug) and re-read `current = await hub.readSnapshot(thread.id)`.
    - For `planStatus`: if `current.slug`, call `await views.currentStatus(hub, current)` (which reads `PLAN.md` without a lock and only acquires `withThread` when `PLAN.md`'s status differs from `current.last_status`), otherwise `null`.
    - Return `{ ...thread, ...current, _planStatus: planStatus }`.
  - Call `remotePlan.refresh(hub, thread)` for each thread in `all` as before.
  - Build `byId` for package item states from `allVisible` overlaid with `all` (so `byId` still contains sibling package member threads even when `options.include` filters `listed` down to a single package thread).
  - Return the same lean or full projection as before.

### 3. Scoped, cached, minimal-field reads in `viewer/app/assistant-actions.js`

- In `run(hub, input, policy)` for `action === 'threads' || action === 'thread'` (`viewer/app/assistant-actions.js:46-65`):
  - Define the `include` predicate:
    - For `action === 'threads'`: `(t) => policy.include(t) && (input.archived || !t.archived)`
    - For `action === 'thread'`: `(t) => t.id === input.thread && policy.include(t)`
  - Call `const list = await routes.listThreads(hub, true, { include })`.
  - If `action === 'thread'` and `list.length === 0`, throw `appError(404, 'thread not found')`.
  - For each `summary` in `list`:
    - Read `const snapshot = await hub.readSnapshot(summary.id)` (instead of uncached `hub.thread`).
    - Extract open cards: `const openCards = (snapshot.cards || []).filter((c) => !c.replaced && !c.answered && !c.retracted_at)`.
    - Clean open cards once: `const cleanedCards = policy.clean ? policy.clean(openCards, 'cards') : openCards`.
    - Collect needs from the minimal object `{ id: snapshot.id, cards: cleanedCards }` via `views.addNeeds(needs, { id: snapshot.id, cards: cleanedCards })`.
    - Clean only `summary` minus `asides`: `const { asides, ...rest } = summary; const visibleSummary = policy.clean ? policy.clean(rest) : rest;`.
    - Compute `status = snapshot.slug ? await views.currentStatus(hub, snapshot) : summary.last_status`.
    - Compute `lead_live = (snapshot.sessions || []).some((s) => s.role === 'lead' && s.live)`.
    - Build the row object with the exact same shape as before, retaining `(snapshot, cleanedCards)` in memory for the `action === 'thread'` branch.
  - For `action === 'threads'`, return `{ threads: rows }`.
  - For `action === 'thread'`:
    - Reuse the already-loaded `snapshot` and `cleanedCards` from the single row (do not re-read `hub.thread(input.thread)` or re-clean the whole thread).
    - Compute `queued`: collect `entry.text` from `Object.entries(snapshot.queues || {})` where `snapshot.sessions.some((s) => s.name === name && s.role === 'lead')`; if `policy.clean`, map through `policy.clean` and filter out `undefined`.
    - Compute `recent`:
      - Call `const chat = await hub.chat(input.thread)`.
      - Filter `chat.items` to `const relevant = chat.items.filter((item) => ['human', 'assistant', 'context'].includes(item.type))`.
      - If `policy.cleanChat`, iterate `relevant` backwards from `relevant.length - 1` to `0`, passing `[relevant[i]]` to `policy.cleanChat` (or `policy.clean(relevant[i])`), pushing non-`undefined` results until `30` items are collected, then `.reverse()`.
      - Otherwise take `relevant.slice(-30)`.
    - Return `{ ...row, cards: cleanedCards, queued, recent }`.

### 4. Parallel transcript reads and ended-session cache short-circuit (`viewer/app/chat.js`)

- In `chat(hub, id)` (`viewer/app/chat.js:136-139`):
  - Replace the sequential `for ... await sessionChatItems(...)` loop with `Promise.all`:
    `const perSession = await Promise.all(thread.sessions.filter((item) => item.role === 'lead').map((session) => sessionChatItems(hub, thread, session)));`
    `const items = perSession.flat();`
  - Session ordering in `items` remains identical.
- In `sessionChatItems(hub, thread, session)` (`viewer/app/chat.js:45-74`):
  - Track finalized cache entry objects in a module-level `WeakSet` (`finalEntries = new WeakSet()`), so `Object.keys(entry)` on `hub.transcripts` entries is unchanged.
  - Define `const ended = session.live === false && Boolean(session.ended_at)`.
  - Before calling `hub.call(thread.machine, ...)`: if `ended`, check `const entry = store.get(key)`. If `entry && entry.parsedKey === parsedKey && finalEntries.has(entry)`, update `entry.lastRead = now()` and return `entry.parsed` immediately without contacting the machine service.
  - When a machine read succeeds for an `ended` session (either `result?.unchanged` matching `current` or `result?.data` stored into `store`), add the stored cache entry object to `finalEntries`. (Do not mark failed/fallback reads as final, so a temporarily unreachable machine will still be retried once it comes back.)

### Non-goals

- Do not change `POST /threads/:id/messages` lock semantics or `projectLead.message()` startup return contract (`{ queued: true }` / `{ queued: true, start_error }`).
- Do not change `machine/service.js` tmux/preflight behavior or `inRepoQueue` serialization.
- Do not change Project Lead archiving rules or UI layout.
- Do not weaken any cross-project privacy boundary.

### Edge Cases & Boundaries

- **Empty `forbidden` or `outsideUrls`:** compiled regex arrays are empty; `containsOutside` returns `false` without constructing invalid `/(?:)/` regexes that match everything.
- **Regex metacharacters in project paths, URLs, or peer_log text:** all terms are escaped before compiling into `RegExp`.
- **URL prefix boundary:** `https://github.com/org/repo/pull/1` must NOT match `https://github.com/org/repo/pull/10` or `.../pull/1/files`, and MUST match `https://github.com/org/repo/pull/1`, `https://github.com/org/repo/pull/1/`, and `See https://github.com/org/repo/pull/1.`.
- **Multi-chunk regexes:** when a workspace has >250 forbidden strings or outside URLs, chunking keeps each `RegExp` small and fast while checking all chunks.
- **Package threads with `listThreads(..., { include })`:** `byId` includes `allVisible` so a filtered `listThreads` call for a single package thread still resolves its `package.items` states accurately.
- **Concurrent slug discovery / status refresh in `listThreads`:** `recordSlug` and `currentStatus` re-read under `withThread` before saving, so concurrent writes are never lost.
- **Ended session transcript cache:** only sessions with explicit `session.live === false && Boolean(session.ended_at)` and a successful machine read are marked final in `finalEntries`; if `pruneTranscripts()` evicts the entry, the next read fetches once from the machine and re-caches it. If `parsedKey` changes (e.g. `parent_title` changed), the entry misses and re-fetches.

### Validation

Targeted unit tests (all must pass, plus new tests covering every Spec item):

```bash
node --test viewer/test/project-lead.test.js viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-thread-list.test.js
```

New tests to add:
1. **`viewer/test/project-lead.test.js`:**
   - Redaction equivalence & edge cases: empty outside sets, regex metacharacters in outside paths/peer_log text, URL boundary cases (`pull/1` vs `pull/10`, `pull/1/files`, trailing `/`, sentence-ending `.`), >250 forbidden terms (multi-chunk).
   - `action: 'thread'` does not read/lock unrelated project threads, cleans only the last 30 surviving `human`/`assistant`/`context` items (skipping `tool` items and returning 30 surviving items even when some recent items are redacted).
   - `GET /api/threads?view=list` (`listThreads`) does not stall while a Project Lead's `POST /threads/:id/messages` is blocked in a slow machine startup.
2. **`viewer/test/app-chat.test.js`:**
   - `chat()` fetches multiple lead sessions in parallel (preserving session order).
   - An explicitly ended lead session (`live: false, ended_at: '...'`) fetches from the machine once, then serves subsequent polls from cache without calling the machine again (while preserving `Object.keys(entry)`), and re-fetches if `parsedKey` changes or the cache is pruned or the first read failed.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-02

**Lanes:** pending

**Changed since Round N-1:** n/a (first round — whole Spec in scope)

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
