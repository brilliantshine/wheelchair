# R5a report: `as_of` uses only proved transcript reads

Remediation 5, gap 1 (the second fix attempt for REMEDIATION-3 gap 2). Implements the "R5a decisions" in REMEDIATION-5.md.

## Commits

- `db62cf0e364d6fd71ecd5325e2fdfa1eec41f9e6`: `viewer/app/project-lead-overview.js`
- `ce119a07d21b2233610adce0f907824ec92aed15`: `viewer/app/chat.js`
- this report's commit (follows `ce119a07`)

**The two test files are not committed.** The edit tool writes only whole files, and the check tool's command size is about 10 KB, so I could not retype `viewer/test/app-chat.test.js` (171,752 bytes) or `viewer/test/app-project-lead-parity.test.js` (97,915 bytes). Following the brief, both are delivered as gzip+base64 unified diffs (see **Patch payloads**), and the same payloads were sent to the sub-lead by message. The validation below ran with both payloads applied through `patch -p1` on top of `ce119a07`. That run also shows that the payloads apply cleanly and give the stated sha256 values.

## Changes

### `viewer/app/chat.js` (`sessionChatItemsWithProof`)

Store entries gain `provedAt`. It is set to `now()` only where the function returns `proved: true` because a machine reply confirmed the entry. `lastRead` is unchanged everywhere.

- `:271-272`: the unchanged reply sets `current.provedAt = now()`, with a comment saying only a confirmed read advances it.
- `:287-290`: the tail reply with `result.end <= current.end` sets `provedAt` only when `result.end === current.end`, which is exactly the case it returns `proved: true`. This line used to be a one-line `if`; it is now a block.
- `:297`: the tail append sets `provedAt: now()` on the new `stored` object. This overrides the value copied from `...current`.
- `:320`: the older-end reply (`result.end < current.end`, same gen) sets `current.provedAt = now()`.
- `:347`: the full parse sets `provedAt: now()` on the new `stored` object.

### `viewer/app/project-lead-overview.js`

- `:159-163`: the comment now says `as_of` is the oldest `provedAt`, that chat.js sets it only on a machine-confirmed read, and that a fallback after a failed read moves `lastRead` but never `provedAt`.
- `:166`: reads `?.provedAt` instead of `?.lastRead`. `as_of` is the oldest finite `provedAt` among the live lead sessions' entries. It is left out when any of them lacks one (`:168`, unchanged). Status `partial` and `reason: 'as-of'` are unchanged.

## Every `proved: true` return in `sessionChatItemsWithProof`, and how it is handled

Line numbers are at `ce119a07`.

| Line | Path | `provedAt` | Why |
|---|---|---|---|
| `:230` | ended-session shortcut (within the 30 s revalidate window) | not set | No machine call. Per the R5a decision, it applies only to ended sessions, which `as_of` ignores. `lastRead` still moves as before. |
| `:274` | `unchanged` reply matching the stored gen and end | set (`:272`) | The machine confirmed that the stored entry is current. |
| `:289` | tail reply ending at or before the stored end | set only when `result.end === current.end` (`:288`) | Equal: the machine proved the same range, so `proved: true`. Less: `proved: false`, not set. |
| `:303` | tail append | set on the new `stored` (`:297`) | The machine supplied the appended range. |
| `:322` | full read whose end is before the stored end (same gen) | set (`:320`) | The machine reply confirmed the stored gen. The function treats this as proved. |
| `:353` | full parse (new or same-hash stored entry) | set on the new `stored` (`:347`) | The machine supplied the full transcript. |
| `:251` / `refresh()` | recursive re-read after a legacy-view change | not set here | It returns the nested call's result. That call sets `provedAt` only on its own machine-confirmed path. |

The `proved: false` returns never set or advance `provedAt`:

- `readLocalFallback` results (`:227`, `:268`, `:332`). `readLocalFallback` itself (`:120-134`) only touches `lastRead`.
- The publication race (`:316`).
- The no-gen empty receipt (`:329`).
- The `catch` fallback (`:355-366`).
- The trailing fallback (`:369-372`).

## Tests

### `viewer/test/app-project-lead-parity.test.js` (payload)

- **Fixture**: `machine.failing` makes the transcript route throw after counting the call, as an unreachable machine does.
- **`asOfHistory`** now reads `provedAt` instead of `lastRead`, and its comment says "last proved read". These assertions still use it unchanged: tests 3, 10, 11, 12, 14, 15, 18, 19, 27, 28, 29 and 30. In each of them `provedAt` equals `lastRead`, because the page read is a machine-confirmed full parse.
- **Assertions that changed**:
  - Test 24 now asserts `provedAt` (it asserted `lastRead`) equals the load time. `as_of` comes from `provedAt` now.
  - Test 26 now clears `provedAt` (it cleared `lastRead`) to get "no readable time". If only `lastRead` were cleared, `as_of` would still be present, so the test would no longer exercise the case.
- **Test 32: the verifier's probe.**
  1. With an injected clock, the test loads the page through the real compact gzip chat route. The overview reports `as_of` 10:00:00.
  2. The clock moves on 5 s and the machine transcript route fails. The page is polled again through the real route. The test asserts that the machine was called and that the fallback set `lastRead` to the new clock.
  3. A fresh overview returns the same `recent` items and an identical `history`, with `as_of` still 10:00:00.
- **Test 33.**
  1. The same failed poll runs, then the machine answers again, and the test asserts the store entry is the same object.
  2. The test wraps `hub.call` so that a conditional read of the current gen and end gets a real `{ unchanged: true }` reply.
  3. A fresh overview's `as_of` advances to the proved read at 10:00:07.
  4. A line is then appended (gen `g2`). Before a poll, the overview still gives the first message with `as_of` 10:00:07, consistent with test 24.
  5. After the page poll, the overview gives both messages with `as_of` 10:00:08, consistent with test 19.

### `viewer/test/app-chat.test.js` (payload)

- **New case**: "a transcript entry advances provedAt only on a machine-confirmed read, while a fallback moves lastRead". It runs on a live session with an injected clock:
  - The full parse gives `provedAt` 1000.
  - An unchanged reply gives `provedAt` 2000 (and `lastRead` 2000).
  - A failed machine read takes the trailing fallback and returns the same items and the same entry object. `lastRead` moves to 3000 and `provedAt` stays 2000.
- **Changed assertions**: the two exact-key assertions on store entries (stamped chat polls `:402`; ended transcript TTL `:629`) now include `provedAt` in the key list.

## Validation

Run on a fresh copy of `ce119a07` with both payloads applied (`echo <payload> | base64 -d | gunzip | patch -p1`):

```
patching file viewer/test/app-chat.test.js
patching file viewer/test/app-project-lead-parity.test.js
494751553ea989329c152ac50b5aa383896e321fdfbbf4a46e4d915a94062859  viewer/test/app-chat.test.js
7d0de4c1996b041671e5f846946b6a6cda0c142f3a51938c730465a16b4dc327  viewer/test/app-project-lead-parity.test.js
cbecba074a5091ea99f18a2d8669cf7f4488fd0b0cc57e2a647e558f1e8735e7  viewer/app/chat.js
b417c0c99b12768e31cfad1dd2064b7bfd822ac10b57e01c54979d4bdcbc09c9  viewer/app/project-lead-overview.js
$ npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js
exit 0
...
1..313
# tests 331
# suites 1
# pass 331
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 48195.971243
```

`grep -n "^not ok"` on the log found nothing.

Also run, because these files read the transcript store:
- `npm test -- test/app-chat-codex-tail.test.js`: exit 0, pass 4, fail 0.
- `npm test -- test/app-chat-tail.test.js`: exit 0, pass 6, fail 0.

**Fidelity check.** Before committing `chat.js`, I applied the five edits to the base file by exact-match script and got sha256 `cbecba07…e735e7`. The committed `chat.js` at `ce119a07` has the same sha256, so the whole-file write changed nothing else. `project-lead-overview.js` was retyped from a full dump. The 331-test run covers it, but no hash comparison against the base was possible: the check copy has a single commit with no base object.

## Break-it checks

Each break was applied to the patched tree, run, and then restored. The restored run passed every time (parity 48/48, app-chat 100/100).

| Break | Parity file | app-chat file |
|---|---|---|
| A: overview reads `lastRead` instead of `provedAt` | fail: 26, 32, 33 | n/a |
| B: delete `current.provedAt = now()` in the unchanged branch (`chat.js:272`) | fail: 33 | fail: the new provedAt case |
| C: trailing fallback also sets `entry.provedAt = now()` (`chat.js:369`) | fail: 32, 33 | fail: the new provedAt case |

My first version of test 33 passed under break B. It turned out the fixture answers "unchanged" only for an unencoded `known=g1:` route, while the real route is URL-encoded (`known=g1%3A79`), so the "unchanged" poll actually took the full-parse path. Test 33 now answers a real unchanged reply for the encoded route and asserts the entry is kept in place. With that, break B fails test 33, as shown above.

## Patch payloads

Both diffs are against the files as they are at `e5980ed989e1d05080ae147a9917bcbe577fc214`. Neither file changed in `db62cf0e` or `ce119a07`. Apply from the repository root with `echo '<payload>' | base64 -d | gunzip | patch -p1`.

### `viewer/test/app-chat.test.js`

- base blob `ebf8394b01b8f1fa20e133a80babef6844c4824a`
- resulting sha256 `494751553ea989329c152ac50b5aa383896e321fdfbbf4a46e4d915a94062859`

```
H4sIAAAAAAACA81X227jNhB9br5iXlpK0MWxFSSIDXezKPah6MMC3ccgCBhpbDORKIek4jWC/HtnSClxGne76V66QiBZ4vDM5cwcKVmWgRzdKdygGTm0biTX66xcSZfzXX5tf5ocTo6z8SSbFDAupken08MinxQnJ0cnxdEYkkM6DpIkgasvhzk7g6w4PU1PIAmXs7MD4ENai8bleNvJOlpLY9GmMI5ne1ZN25HL8/FFCmJ0Nx6RqVWttqMaZTVyRmpbGrV2b250u9Hz5c/F26NfnFT1fCwGwJLsHaB2ZgtzWHVX+dM+my/RRaLxeLwj2wmhQly/82G8v7rG0uU3uLWRB4pz2xoXxSmcC9SVoPCWqPmyknbF11pa9yeD0m+f486vP3DLN25l2OCixyLvyXf0vjbtHVZv3f5IXlLRR0Ee3m90iIN34kcnKJCFrC0O+wJcTu7I7NIpVyNVXnxAoqIS+8AjuZHKge8xPkVEE6OLOM6Vw8aeH17k7IsefnDSOKxgYdoGekzyzO12PDnmdguX0G6BfYKjCO6BumQKUQzzX8GpBlMoZV1PKZatLiG6TME3nF+/92s2SWagFhAtqKlizqzdgMYNvDOmNZFoF4taaaQAwKDrjA4IudJl3VVoI9G3pojhDWF2mtLTS6ym4ExHARBxU6KPWCAmpzCGB5iSXSWdnIKRm30WMzJ6mD1lF+rtE1RkIZjTRpYrCozuGsE7gmU/P6EWsuHlOrRJWSu6KWtJUdNtre5o0bPq/WJ1KR0Z+ME/HNOfeBbCQhk6zyHw2Lv5jZj8ndkLdIYw02E1nr16NP/PwfxRxpL7loo1OaVjNkRlnVGlC3G9hoI0EBfPno+j7/xHTe49Fqzqs1cyvA920sPuV4l+PsTX8FQMulAcp8ekC3SZHPXCwANN/nyLfw1fJ5zVA58OEn5NRkLCUzf3TS6rO6lLtDDQDK2ut3QCOUxsRkNBpDSkcMHtZqWoMpIjra9keQMNbbWw00u9fAXZ4l4Nc3X/Ih/SjTmh3nbKYCTynF/sIy+615YlrEY3sD0mstPnRXpCJl2ipyx8Njq/B7dds5J0VBSKpjVqqTSL2I1iwRKrrpGa5IJEieKRS+Q1AnJUE17Gum4FS9pFvOPjP0n2D6rUyTdXag7xmafvIMjJ317ifls+dHbqWyiYDZrFArKz7YtV619DmPguFlI/0Unsr2nkvI0laATrWkPP+wldSqX/Obth6gL0s+wKL4/9xDAf3yrVXaxPUpSGnD4jmSLUiavxKDPWqboG13blqi+U3yVeUXZfjV7IoGoJRrduEMFHDfSIrJzJAQTlZEkC/LhuLXumz75sYRDByRvMfGyGPvtMZUFqwsWF7GpHhi3dAzZrt6WpsO6FMj5+rXj8Tynh539bsR5RJFM4p/9R1kprFoz7h0cG+5XbDju0vMJT+hfSKfcOqQ0AAA==
```

### `viewer/test/app-project-lead-parity.test.js`

- base blob `0b1e515d3b3030af5aa7dba23a4308aa7947f273`
- resulting sha256 `7d0de4c1996b041671e5f846946b6a6cda0c142f3a51938c730465a16b4dc327`

```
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
```

## Not done

- **Test files not committed**: they are delivered as patch payloads, for the size reasons given at the top. The sub-lead needs to apply and commit them.
- **No visual evidence**: this is a server-side change with no visible UI.
- **No `docs/guide/` or `COMPLETION.md` edits**, as the brief says. The sub-lead remaps the `Source:` lines.

## Choices

- `viewer/app/chat.js:287-290`: the tail reply `result.end <= current.end` sets `provedAt` only when the ends are equal, the one case that returns `proved: true`. This follows "any other `proved: true` return that follows a machine reply".
- `viewer/app/chat.js:320`: the older-end full reply (`result.end < current.end`, same gen) sets `provedAt`, because the function returns `proved: true` there after a machine reply. The brief lists it as "the older-end reply".
- `viewer/test/app-project-lead-parity.test.js` test 33: the fixture's unchanged reply never matches the URL-encoded `known=` route. Test 33 wraps `hub.call` locally to give a real unchanged reply, rather than fixing the shared fixture. This keeps every earlier test's behaviour unchanged.
- `viewer/test/app-project-lead-parity.test.js` fixture: added a `machine.failing` flag. The transcript call is counted before it throws, so the tests can prove the poll reached the machine.
- Test 26 now clears `provedAt` (it cleared `lastRead`) so it still exercises "a live lead with no proved time".
