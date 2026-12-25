# T1b report: the overview reads the thread page's compact chat cache

Commits: `2635e1031` (chat-cache key helper), `f8aa2249a` (overview), `1b57091a7` (tests), plus this report.

## What changed

### `viewer/app/chat-cache.js`
- `:427` new exported `chatCacheKey(id, compact, encoding)`. It is the exact expression that was inline at old line 443: `id + (compact ? '\0' + JSON.stringify(compact) : '') + (encoding === 'gzip' ? '\0gzip' : '')`.
- `:448` `conditionalChat` now builds `cacheKey` with `chatCacheKey(id, compact, encoding)`. This refactor keeps behaviour the same. It is the only use changed.
- `:623` added to `module.exports`.

### `viewer/app/project-lead-overview.js`
- `:71` `cachedEntry(hub, id)` looks up exact keys in this order: compact latest + gzip, compact latest + identity, plain + gzip, plain + identity. "Compact latest" is `normalizeQuery(new URLSearchParams({ compact: '1' }))`, and each key comes from `chatCacheKey`. It uses `entries.get` only, so there is no iteration and no LRU change. The first entry found is used.
- `:84` `decodeBody` first checks that the stored `bodyBytes` (the field `setIfUnchanged` and `conditionalChat` store, `chat-cache.js:571`) is a non-empty `Uint8Array`. A gzip entry is then decoded with `zlib.gunzipSync`; an identity entry is read as it is. A decode or parse failure gives `stale`.
- `:93` `cachedHistory` keeps the existing `bodyBytes`/`deps` presence check (`not-loaded`). It still runs `validateCachedEntry` inside the history budget (`timed-out` / `stale`) exactly as before.
  - Compact entry: items are `page.rows` rows that carry `item`, mapped to `row.item` (`:107`).
  - Plain entry: `body.items`, as before.
  - Both: `body.thread.id === id && policy.include(body.thread)` when `thread` is present (`:112`). After that come the unchanged type filter, imported cutoff (only with `policy.filterImported`), per-item `policy.cleanChat` and the 30-item cap.
- `:130` `history` is `{ status, source: 'compact' | 'full' }`. It is `partial` for a compact entry whose page has `older` non-null and fewer than 30 eligible items, and `complete` otherwise.
- `:224` the byte guard still sets `status: 'partial'` and keeps `source`.
- Nothing else in the output contract changed.

### `viewer/test/app-project-lead-parity.test.js`
- Fixture (`overviewFixture`):
  - The stalled transcript route now holds requests until `machine.release()`, so a page request can be started while the route is stalled and finished afterwards.
  - New `loadThreadPage(id, { compact, gzip, query })` drives the real chat route, `routes.js` `handle` for `GET /wheelchair/api/threads/<id>/chat?compact=1`, with `accept-encoding: gzip` by default. It uses the same `PassThrough` route-invocation pattern as `app-chat.test.js` ("decorateChatResult and GET /threads/:id/chat route ...").
  - New `COMPACT_LATEST` constant.
  - `loadPage` (the plain `hub.conditionalChat(id)` read) stays for the existing tests.
- Test 3 is reworked; tests 10 to 15 are new or updated (mapping below).

### Compact body thread identity
A compact latest body always carries `thread`. `viewer/app/compact.js:230` is `return { thread, asides: ..., ... page: { rows: ..., older: ..., ... } }`. So the `thread.id` and `policy.include` check always applies to compact entries; no compact entry is accepted on its key alone. If a body ever lacked `thread`, only its key (built from `id`) and `validateCachedEntry(hub, id, entry)` would bind it to `id`. `validateCachedEntry` requires the current thread snapshot to be the very frozen object the entry was built from (`chat-cache.js:343-345`).

### When `recent` is filled
`recent` is filled only in this case. A thread page read for this thread (or another compact-latest or plain chat read) has completed since the last thread change, without pending sends. Its cache entry is still valid. "Without pending sends" means no `pending` / `pending_at` in the request: such a request normalizes to a different key, which is never looked up. "Still valid" means `validateCachedEntry` passes within the history budget.

## Test mapping (brief item → test)
1. The reworked T1 test 3 → `thread-overview 3. stalled history returns waiting IDs in time, and the thread page gzip compact read then supplies recent messages`.
   - Phase 1: the page request is held on the stalled transcript route. The overview returns waiting IDs and `not-loaded` within 5 s and makes no transcript call.
   - Phase 2: the route answers and the page request completes with `content-encoding: gzip`. The entry is stored under the literal key `id\0{compact latest}\0gzip`, which equals `chatCacheKey(...)`, and no plain entry exists. The overview then has `recent` with `history: { status: 'complete', source: 'compact' }`.
   - Phase 3: a single default-budget run on a stalled validation finishes in under 10 s with `timed-out`.
2. Identity compact page → `thread-overview 11. an identity compact thread page read supplies recent messages` (`source: 'compact'`).
3. A plain non-compact entry is still used:
   - `thread-overview 12. a plain full chat entry from the non-compact route is still used`: route, plain + gzip → `source: 'full'`.
   - `thread-overview 10. ...`: plain identity via `loadPage` → `source: 'full'`.
4. A pending variant is not used → `thread-overview 13. a compact page read with pending sends is not used` (the pending entry is confirmed cached, and the overview reports `not-loaded`).
5. Compact gzip beats plain → `thread-overview 14. a compact gzip page wins over a plain entry for the same thread`.
6. `conditionalChat` stores and serves the same keys:
   - Existing `app-chat.test.js` tests `conditionalChat reuses strong ETag and 304 before assembly/decoration on large unchanged threads` (`:673`), `synthetic long thread measures legacy identity, compact identity and actual gzip transfer` (`:2143`; three representations, distinct ETags, a 304 per representation) and `chat cache bounds variants and invalidates all variants for a thread` (`:2130`). All pass.
   - Tests 3, 11 and 12 here also assert the literal stored key format.
- Extra (objective 5) → `thread-overview 15. a compact page with older rows and few messages reports partial history`.

## Validation

```
$ npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js
exit 0
...
1..294
# tests 312
# suites 1
# pass 312
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 48460.659414
```

Chat-cache test files: `ls viewer/test | grep -i cache` prints nothing (grep exit 1), so there is no separate file. Chat-cache coverage lives in `app-chat.test.js`, which is in the run above.

## Break-it checks
Each break was applied to the committed code. Then `node --test --test-name-pattern="thread-overview" test/app-project-lead-parity.test.js` was run and the code restored:

```
[baseline] exit 0 ::
[A-no-compact-keys] exit 1 :: thread-overview 3|11|14|15
[B-no-gunzip] exit 1 :: thread-overview 3|12|14|15
[C-prefix-scan-reads-pending] exit 1 :: thread-overview 11|12|13
[D-no-partial] exit 1 :: thread-overview 15
[E-no-full-keys] exit 1 :: thread-overview 1|4|10|12
[F-conditionalChat-key-drift] exit 1 :: thread-overview 3|11|13|14|15
[G-full-before-compact] exit 1 :: thread-overview 14
```

What each break did:
- A: dropped the compact keys.
- B: decoded gzip as identity.
- C: added a fallback prefix scan, which reads the pending variant.
- D: always reported `complete`.
- E: dropped the plain keys.
- F: changed `conditionalChat`'s inline key separator.
- G: put the plain keys before the compact ones.

## Could not do
- The check sandbox has no earlier revisions, so I could not `git diff` the test file against `0a31712a8`. The test file was rewritten in full through the single-file edit tool. Lines 1 to 1164 (tests 1–16) were copied from the original without changes, and all of them pass in the run above. A reviewer should confirm with `git diff 0a31712a8 -- viewer/test/app-project-lead-parity.test.js` that only the thread-overview section changed.

## Choices
- `viewer/app/project-lead-overview.js:224`: when the byte guard turns history `partial`, it keeps `source` (`{ status: 'partial', source }`) rather than dropping it, so `source` is always present on `complete`/`partial`.
- `viewer/app/project-lead-overview.js:84`: the "check the stored bytes first" step requires a non-empty `Uint8Array`. A gunzip or JSON failure maps to `stale`, the same as T1's parse failure.
- `viewer/test/app-project-lead-parity.test.js` fixture: the stalled transcript route now holds requests until `machine.release()` instead of never answering, so the reworked test 3 can finish the in-flight page request. Test 3 waits, with a deadline, for the page request to reach the route before calling the overview.
- Added test 15 for the compact `partial` rule (objective 5), which the brief's test list did not name.
