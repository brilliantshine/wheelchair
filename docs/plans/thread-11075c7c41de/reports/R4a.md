# R4a report: the overview's history proof reuses the request's polling rows

Remediation 4, gap 2. I followed REMEDIATION-4.md "R4a decisions" 1-4 as written.

## Changes

Committed by me:

- `viewer/app/project-lead-overview.js` (commit 4dcbad9a)
  - `overview` keeps the rows from `listThreads` through the new `onPollingThreads` hook (lines 186-190) and passes them to `cachedHistory` (line 200).
  - `cachedHistory` returns `unavailable`, `not-loaded` when no rows were captured, so the proof never runs without them (lines 128-129). It passes the rows on to `checkEntry` (line 135).
  - `checkEntry` takes `pollingThreads` (line 101) and calls `isDynamicProofCurrent(..., { pollingThreads })` (line 109).
- `viewer/app/project-delegation.js` (commit f85c1469)
  - `publicForTarget(hub, targetId, { threads } = {})` (line 483). If it is given rows, it uses them and makes no `pollingThreads`/`allThreads` call (line 490). Otherwise it scans as before.
  - The loop itself is unchanged. Rows that are not project leads are skipped in memory, and so are project-lead rows whose polling facts do not list the target. Candidate project-lead rows still get the fresh `threadSnapshot` re-read and the identity checks.
  - `cacheKeyForTarget(hub, targetId, options)` passes `options` through (lines 531-532).

Sent as patches. I did not commit these; the sub-lead applies them:

- `viewer/app/routes.js`: `listThreads` keeps the raw scan in `scanned` and calls `options.onPollingThreads(scanned)` before the `visible()` filter (lines 1169-1172 after the patch). Callers without the option behave as before.
- `viewer/app/chat-cache.js`: `isDynamicProofCurrent(hub, id, thread, deps, noticeIndex, options = {})` (line 317 after the patch) passes `{ threads: options.pollingThreads }` to `cacheKeyForTarget` (line 321). Callers without the option get `threads: undefined`, so the lookup scans as before.
- `viewer/test/app-project-lead-parity.test.js`: adds the `countProofReads` helper (line 1825 after the patch) and tests 28 (line 1851), 29 (line 1870) and 30 (line 1896), appended at the end of the file.
- `viewer/test/app-project-delegation.test.js`: adds test `R4a 31` (line 2343 after the patch), appended at the end of the file.

No new cache was added. I did not touch `docs/guide/`: the only file whose existing lines moved is `routes.js` (+3 lines after line 1168), plus 2 comment lines in `chat-cache.js` before `isDynamicProofCurrent`.

## Test mapping

| Brief | Test | What it proves |
|---|---|---|
| 28 | parity `thread-overview 28` | Warms the compact gzip page through the real chat route, then adds 20 unrelated threads: 10 in other projects (5 of them on `remote`) and 10 in the same project with no delegation. During the proof it counts `pollingThreads`/`allThreads` calls, `hub.state._pollingFile` reads and `threadSnapshot` reads. Expected and actual: `{ proofs: 1, scans: 0, files: 0, snapshots: [target] }`. The overview still returns the cached items with `partial`, `as-of` and `lead_live: true`. |
| 29 | parity `thread-overview 29` | Three cycles. In each, the page is cached and the overview is shown to use it. Then the delegation changes with no page poll, and the overview must report `unavailable`, `stale` with `recent: []`. The changes are: **added** (the project lead starts driving the target), **updated** (new finish and `updated_at`) and **stopped** (`stopFromUi`). |
| 30 | parity `thread-overview 30` | The proof gets the overview's rows with the polling facts removed from every row. The delegating project lead is still re-read fresh, so the cached history is used (`partial`, `as-of`), and the full lookup gives the same key as the one cached. The re-reads are `[target, other project's lead, delegating lead]`: only project-lead rows. The five plain rows, which sort first, are not re-read, and there is no scan. |
| 31 | delegation `R4a 31` | `publicForTarget`/`cacheKeyForTarget` with `{ threads }` give the same result as the call without it for an active, an absent and a stopped delegation, and make no `pollingThreads`/`allThreads` call. |
| 32 | existing suites | `app-chat`, `project-lead`, the delegation suite and the parity suite all pass unchanged (output below). |

There are no real waits. The tests use the fixture's injected 1000 ms budgets (`fast`).

## Break-it checks

Each check ran in an isolated copy, with the break applied to the fixed code:

- **28 and 31**: `publicForTarget` ignores the given rows (the line goes back to always scanning). Test 31 failed (`not ok 42 - R4a 31`), and so did test 28 (`not ok 86`). Test 28's probe counted `{"proofs":1,"scans":1,"files":23}`: the verifier's 23 polling reads, from 20 unrelated threads plus the fixture's 3. With the fix: `{"proofs":1,"scans":0,"files":0}`.
- **29**: the proof skips the delegation key whenever rows are given (`if (!options.pollingThreads && canReadDelegation(...))`). After the added, updated and stopped changes, the overview still returned `{"status":"partial","source":"compact","reason":"as-of",...}`, so test 29's `stale` assertions fail. This also shows that the `stale` result comes from the delegation key alone and not from another proof.
- **30**: a candidate with missing facts is skipped (`if (!facts || !facts...)`). Test 30 failed: `history: 'unavailable'` where `'partial'` was expected, and the snapshots were missing both project-lead re-reads.

All restored. The final run is below.

## Validation

Run on commit f85c1469, after applying the four patch payloads below with `git apply`. The resulting sha256 of each file matched:

```
applied routes
applied chat-cache
applied parity
applied delegation
b6131846bb41943a63a276265515f430bfd50e23e8af7fbe7e0545a94df820f7  viewer/app/routes.js
31cebc07a54f62135ae8d014eb001acab466ffe2d0b9fd83d44f71c9cd2b8ee6  viewer/app/chat-cache.js
fca1773e7976a8ac049c0743747338f9ba8c10ae9d32b8b2be8223a54cf261f3  viewer/test/app-project-lead-parity.test.js
06d9f0be798b1bd7dd2b4b25663bb3843c7e17d3e1434309f84dfc6ae5286fbf  viewer/test/app-project-delegation.test.js
$ npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js
exit 0
1..310
# tests 328
# suites 1
# pass 328
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 48253.591816
```

## Patch payloads

Each payload is the unified diff of one file against commit f85c1469 (base blob shown), compressed with `gzip -9n` and then base64-encoded. To apply one: `echo <b64> | base64 -d | gunzip | git apply -`.

### viewer/app/routes.js

Base blob aa32362fe3f454f6b94e60a2ca2e060e423bcbc3. Resulting sha256 b6131846bb41943a63a276265515f430bfd50e23e8af7fbe7e0545a94df820f7.

```
H4sIAAAAAAACA61SXY+TQBR976+4PhVSoO1uUxM36KqJZpOtNtnqizFmYC5l3NkZZIatTbP/3TsFWkpsNEYe4HI/zjn3g4ssgzBcCwts/Chwg+WYFcW41JVFE303kPzWPRCK409g7PLicn4RRcmMI7vMYDqZzGezQRiGZ/AGo9HoHOb1NYTT6XwePIfR/judAPmY2aoUskqlVmgFOVNc4oKluVDo5VUSQIk/KjTWGabQymAAibCG3ppvA2CVzVFZkTKL3B/0AaUwdpWXyLip4SQyBTHYsiIgXbgkQ/+7Jx92A3BPSh4LO1h+vL29+fD+27vXb1d38ERJTooo0RtG40JLKdSaOhv6V926okqkE+PIY2AbRtPv1GVUpzdhVYTUouQlqj1EZBQrTK6tE0mA4RGwZJvPwohEIuF5NeBj7eh09KqhIk/UaGvb9uFFJ8ikPAR8P8qEtFh6FuKXfyOzJe50GYD1SfHoqNikTCnkJPffpTWA4zGscnQzgFJv3NIx0yXWAxBS2C3UHRBoAEYDg5RgsAShwObCtOdDbkV2ZZDc+EBhY4kJdObuygl226xJRQae3RZIseZAIq2WJ8ohjmMYtlc29M8mes0wTif0x522Vf9xQXBC/2Z74xakcAMLVnhHQdED/Xp2r953pF9qOxKcgPbm1x4cDfzYTQepkd4Fe1bbZqF5RRnCfFI0rHvkS5beszXe2Spp8oNWZo/NoMTU7s+rtyShUllx7O3G3d9BYKupV7K/w0PS1eAXGthJmzoFAAA=
```

### viewer/app/chat-cache.js

Base blob db9e0c02f8ef28bf73849f4a4508469b29f1c3f9. Resulting sha256 31cebc07a54f62135ae8d014eb001acab466ffe2d0b9fd83d44f71c9cd2b8ee6.

```
H4sIAAAAAAACA8VTUU/bMBB+z684XmirNG67oqGBurKB0GDS2Fa0Z0xyacyMndkOJSr97zs7pS0doD1M2pMT3/n7vvvuLhN5DkkyFQ54707gDE2Pl2UvLbhLUp4WyG4sXL8YioTK8B6y63fYT/uM8f39/rA/hEG//3ZvL0qS5BXcKI7j17CPjiAZDt50BwOIwzkEusorlTqhFaS8dJXBk1rxW5FO+G0psV1U110QWRdcYZDTOQeD1nHjjrn6VmGFMIKcS4tdUHoGiwgAFoeR/4gSbmuVrhmEXYJ/NVrnx5UxqNyfFBmW1qM5keKZ96MD8yju9eBKlx7HslJLKdT0MjywVwewvACjZ5ZwkIqREg1w6TNqsClXCjMQiqLCUg2/KirjMORmKHHKg0Kp9c+qhMqiDYwUvqVH1hEK6LzB8UR4h6ZeKgY+5UKxKP5H5XZhWSdZO1/44snTlP5dsHgEri6RxBASCxejEbQeWVswfgy0O3AAJ9xh83PoYUQObU/I8L4U1MkPDnbouaqkhN1deCZUkaRcePMo7unej7bSOmQnTY5q5mBF09THuLWCBkY5/769s1HnmAn73beHhD48bDrAyF3rLfQCAlkT/NFcd7YZk4aRmuPxTlb9bMwOAMJOSkwFl52gg8847agfA6qh3WK90ugbTF2yHgZamVaHhe35jPWpNpfcTHHVQBKxUrd+RJnb4uL/IM7vaeO/PYDntwYWf13BsqEftZbIg25mqrAHn7jKdJ5flHbMCm7bT23ZTnoBNwBWpdSk6kydSjEt3Jj5agjOT0Z/A3Mr7wXI88nFF2adIXaR14GgaFRMHHeVXcOPx2H4NxieJJ5bGrctjt8Flvn85QUAAA==
```

### viewer/test/app-project-lead-parity.test.js

Base blob caa09eb742ca00d935f330410bee41ab24022f73. Resulting sha256 fca1773e7976a8ac049c0743747338f9ba8c10ae9d32b8b2be8223a54cf261f3.

```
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
```

### viewer/test/app-project-delegation.test.js

Base blob 394e9086e68ce0a2359b587e052b5781188039ac. Resulting sha256 06d9f0be798b1bd7dd2b4b25663bb3843c7e17d3e1434309f84dfc6ae5286fbf.

```
H4sIAAAAAAACA5VV227jNhB991fMm2TYouXYSJs1UuxDd9HLNi2y6UtRwKClsc1dmlRJKo4RGOhv7O/tl3RISr4kTrYGAicWZ86cOYc6KcV8Dlm2EA744F7gGs3AoXUDXlVZZfQnLFxWosQFd0Ir5s/YJwuzM4o7QpX4AKOrMV7l3zP2HZ9zPrqCYZ5fjsedLMvOmt3p9XrnzX/7FrKL0eiqP4Je/H0J9Mwfp4ktlljWEi0Y5CV9lLxwFrjSbokGGtiv/36x1PDgkj5wu1EFOLj+AR47AFBoZR012lrSQ+BrLvzXf2phME0Y8/QGLT1JQzKaQPwscUu6rBS24q5Ypst61odHiIdvYM+MZhZcSqEWU4vWxtN1kbUFZeapJ7DtQ0IgSXfiaXFr0ThGPLhMIzu2g2QS1cIt+zDsTtrKUqO90e63QOaXj7/fMOsMDRXzTdPf7YPCNdzi4t1DleraWVEiE2X3TJBB0PbAqta9gae+pY9epxftuR1zGA0ZVPVMiuK9NnfcLNDBWrglEEpQBs3fiYVKB43A6LWFlSdApvoSW3Cl/InU+nNdkbdleGbBm+wPhLMo5ztvU9eN7vZad4udsRZdXaWeIoBjfO7QpGkoL6S2mBbdeBb7rDnsxPJu6a1KC2+0E04iOXnr+ca1krh8281nFpX7JsAN3tNNLY24R/UEoZK77oIaHf4Rhf4QQA4rH4GuDmx35Sv+GX+qZ++NXn0MKxendqYeFvdu1pbkTdT2GvLwZDCAOzJB6UxX3uvWhVjFKUtwrg1OolV8hW3Bwu9DTwm98bQO75mrjdoXt2a2XrID0/Sq4gb9StFWuqk7X9siFwS1u739Rs1Nilrbxuy9pFyoXXlzcX/cp86Tmxpfa5r8HORX3LyCU3C6wFTyDaRHOGZLd1jK5u9gJ3U1Dc9Xo+N5rULgQMoYozm2S5DRm941DCet4MeNjDJNblJS3A/0XRPYHow54PD/R+ybXoN3ZtM6uAu5ErF6F4LuTFfCa9SKRckUfGkFfpKhZxt1EpwKW/wtzIWipWkf8Fno8IRFk8OjvUKkRwRp7fHYATfq9BLZJnMxcqxk30cUa7gG9lMiJeyScoUw1dRP21AyKr3+2Wp6epFfXGbDi2w4vsuHb/Kcflie5389zS6y/B736RPfxTROi4XH6oZ61jCe+v+T0yje1LOr5Ms91nFX00VJ4vfkVOURiZirngftVcsW+gXJrNOVj8E/xSnRXtBl+FyXVwg1qhyxOawOL0sfctrRB18TkLXFMgRhTEqfkWF3P+8/HmMNy9kJAAA=
```

## Not done

- I committed only two of the four source files. `routes.js` (134 KB) and both test files (91 KB and 117 KB) are too large to write whole, as the brief expected. I also sent `chat-cache.js` (29 KB) as a patch instead of retyping it whole (see Choices).
- No test covers the overview's `not-loaded` branch when `listThreads` captures no rows. In practice `listThreads` always calls the hook before it can return a list, so the branch is a guard.
- No screenshot: nothing visible changed.

## Choices

- `viewer/app/chat-cache.js`: I sent it as a patch rather than committing it. Its change is 2 lines in a 29 KB file, and retyping the whole file already hit my output limit once in this session, which risked a silent typo.
- `viewer/app/project-delegation.js`: `Array.isArray(threads)` decides whether the given rows are used. Any non-array value, including `undefined`, falls back to the existing scan.
- `viewer/app/project-delegation.js`: the existing `hub.pollingThreads ?` test still decides whether candidates are re-read. That keeps the `allThreads`-only hub behaviour unchanged when rows are passed in.
- `viewer/test/app-project-lead-parity.test.js`: the 30 test saves the other project's lead and the plain threads after the delegation, so they sort ahead of the delegating lead. The lookup stops at its first match, so only rows sorted ahead of the match show up in the re-read count.
- `viewer/test/app-project-lead-parity.test.js`: polling-file reads are counted by wrapping `hub.state._pollingFile`, the per-file reader that `_pollingThreads` uses.
