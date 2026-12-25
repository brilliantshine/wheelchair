# R2a — cache selection and peer history in the overview

Remediation 2, gaps 1 and 2. The overview change is committed as `8a4622c9e`. My whole-file write tool cannot take the test file (about 134 KB). The five new tests went to the sub-lead (`wc-11075c7c41de-sub-lead`) as a gzip+base64 unified diff, as the brief says. Its base commit and the resulting file's sha256 are below.

## Changes

### `viewer/app/project-lead-overview.js` (committed, 8a4622c9e)

- `:20-21`: two new limits, `LIMITS.peerLog = 10` and `LIMITS.peerLogText = 500`.
- `:73` `cachedEntries`: returns every existing entry among the four exact keys, in the existing order (compact latest gzip, compact latest identity, plain gzip, plain identity). It used to return only the first. It still never iterates over the cache.
- `:100` `checkEntry`: holds the per-entry checks moved out of the old `cachedHistory`:
  - expiry;
  - snapshot identity through `entry.deps.threadRef`;
  - `isDynamicProofCurrent` inside `within`;
  - body decode and shape;
  - `body.thread` id and policy.

  It returns `{ body, all }` or `{ failed: 'stale' | 'timed-out' }`.
- `:126` `cachedHistory`:
  - computes one deadline (`:127`) and gives each `within` the remaining time, `Math.max(0, deadline - Date.now())`;
  - uses the first entry that passes;
  - if none passes, returns `timed-out` when any proof timed out, otherwise `stale` when any entry existed, otherwise `not-loaded` (`:136`).

  The import cutoff, `cleanChat` and partial marking after selection are unchanged.
- `:228-232`: `peer_log` comes from the cleaned row `threadRow` returns. The overview keeps the last 10 entries in their original order and with their existing fields. It clips `text` to 500 code points with `clipChars` and records `peer_log.text` in `clipped`. `omitted.peer_log` counts the dropped entries. The field is left out when the row has no `peer_log` or it is empty.
- `:267-269`: the byte guard now drops `peer_log` entries oldest-first, after `queued` and before non-waiting cards. It counts them in `omitted.peer_log`.

### `viewer/test/app-project-lead-parity.test.js` (sent to the sub-lead as a diff)

Five tests are appended after `thread-overview 18`; no existing lines change.

- Diff base: this file is unchanged from `75e958e4d` through `8a4622c9e`; apply on top of `8a4622c9e`.
- sha256 of the resulting file: `b2a656076303b39ff0f9758930f9750ec59edf80b933f6a15a9760b105af8007`.
- Apply with: `base64 -d | gunzip > p.diff && git apply p.diff`. Before sending, I checked in a clean copy of `8a4622c9e` that the transcribed payload applies (`git apply --check` passed) and that the resulting hash matches.

## Test mapping

| Brief # | Test name |
|---|---|
| 19 | `thread-overview 19. a stale compact entry does not hide a fresh plain entry from the non-compact route`: warms the compact gzip page through the real chat route; then adds a transcript message (new rows, new generation) and refreshes the plain page through the real non-compact route. It asserts that the compact entry is still cached and that the overview returns both messages with `{ status:'complete', source:'full' }`. |
| 20 | `thread-overview 20. no passing entry reports stale, not-loaded or timed-out within one shared budget`. Three cases: no entries gives `not-loaded`. Both entries put back after a thread write gives `stale`. Two fresh entries whose `isDynamicProofCurrent` never settles give `timed-out`: both proofs are tried, and the call returns in under 1800 ms with a 1000 ms injected history budget. |
| 21 | `thread-overview 21. peer history keeps the newest ten entries from the thread read with clipped text`: the thread with no peer log has no `peer_log` field and no `omitted.peer_log`. With 12 entries, one 600-emoji text: the overview equals the CLI `thread` read's last 10 with that text clipped to 500 code points; `omitted.peer_log: 2`; `clipped` includes `peer_log.text`. |
| 22 | `thread-overview 22. cross-project peer history is cleaned as in the thread read`: one outside-project entry and one local entry. The CLI read keeps only the local one, the overview's `peer_log` deep-equals it, and the overview JSON contains no outside thread id, text or session. |
| 23 | `thread-overview 23. the byte guard drops the oldest peer history after queue texts and before cards`: a focused case. It lowers `LIMITS.responseBytes` to 500 bytes under the unconstrained response and restores it in `t.after`. Asserts: every queued text is dropped (`omitted.queued: 4`); at least one peer entry is dropped oldest-first (the rest equal the base's tail); every card, waiting and non-waiting, is still present, with no `omitted.cards`. |

Only injected budgets are used. No test waits out a production timeout.

## Validation

The brief's command, run in a clean copy of `8a4622c9e` with the test diff applied (the payload was checked to have sha256 `d497c24a…` before applying):

```
$ npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js
exit 0
  duration_ms: 47.838559
  type: 'test'
  ...
1..302
# tests 320
# suites 1
# pass 320
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 49560.298288
```

Count of `not ok` lines in the log: 0. Separately, the parity file on its own with the new tests: `# tests 39 # pass 39 # fail 0`.

## Break-it checks

Each check broke `project-lead-overview.js` once and ran the named tests with `node --test --test-name-pattern`. Each test failed, and the file was restored afterwards.

| Break | Test(s) | Result |
|---|---|---|
| Stop after the first existing entry, pass or fail (the old behaviour) | 19 | `not ok`, fail 1 |
| Give each proof the full `budgetMs` instead of the remaining time | 20 | `not ok`: "took 2007 ms against a 1000 ms history budget" |
| Report `not-loaded` instead of `stale` when entries existed | 20 | `not ok`, fail 1 |
| Never add `peer_log` | 21, 22 | both `not ok` |
| Keep the oldest ten (`slice(0, 10)`) | 21 | `not ok` |
| Do not clip peer text | 21 | `not ok` |
| Read `snapshot.peer_log` (uncleaned) instead of the cleaned row | 22 | `not ok` |
| Drop non-waiting cards before peer history | 23 | `not ok` |
| Drop the newest peer entry instead of the oldest | 23 | `not ok` |

## Could not do

- I could not commit the test file myself: the whole-file write tool cannot take about 134 KB. It went to the sub-lead as a diff, per the brief.
- The check tool refused about half of my large commands with "Wheelchair tool unavailable". The likeliest cause is a request-size limit of roughly 10 KB, so I sent the test text compressed. None of the refused commands produced results, and none are cited here.

## Choices

- `viewer/app/project-lead-overview.js` `cachedHistory`: an entry missing `bodyBytes` or `deps` is skipped and does not count as existing, so it still yields `not-loaded`. This keeps the earlier behaviour for such entries.
- `viewer/app/project-lead-overview.js` `cachedHistory`: after a timed-out proof, the remaining entries are still tried with whatever budget is left (possibly 0 ms). The brief's "if none passes ... timed-out if any proof timed out" implies this.
- `viewer/app/project-lead-overview.js` byte guard: when the guard drops every peer entry, `peer_log` stays as an empty array, with the count in `omitted.peer_log`.
- `viewer/app/project-lead-overview.js` result: `peer_log` sits after `queued` and before `context` in the response object.
- `viewer/test/app-project-lead-parity.test.js` test 23: the focused byte-guard case lowers the exported `LIMITS.responseBytes` and restores it, instead of building a 450 KB fixture.
