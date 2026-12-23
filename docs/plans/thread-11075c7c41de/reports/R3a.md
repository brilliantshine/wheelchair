# R3a report: cached history from a live thread is marked partial as of the hub's last read

Remediation 3, gap 2. Implements the "R3a decisions" in `REMEDIATION-3.md` exactly as written.

## Commits

- `75fcc961ac816eddb4c62892ac7282b393e61ff3`: `viewer/app/project-lead-overview.js`
- `57beda2f5e50623fc098ce075cb060bed7855e23`: `protocol/app/project-lead.md`
- `69d2f778bd38653e01c2a26e94ce910ce8e60c43`, then `549ae336397f12e960f1697728ce2a189987ac77`: `docs/guide/assistant-and-project-lead.md`. The second commit restores the `viewer/pages/thread.js:2599` reference on the last `Source:` line. I mistyped it as `2600` while rewriting the whole file, and the second commit fixes it.
- This report.
- **`viewer/test/app-project-lead-parity.test.js` is not committed by me.** The edit tool only accepts whole files, and retyping an 86 KB file is the risk the brief warns against. As the brief's write-size fallback says, the test changes go to the sub-lead as a gzip+base64 unified diff (below and in my message). All test runs in this report used that patch applied on top of my commits.

## Changes

- `viewer/app/project-lead-overview.js:126-167` (`cachedHistory`):
  - `:159-165` run after an entry has passed its proofs. They use the same `snapshot` the proof used to find lead sessions that are not ended (`role === 'lead'` and not `live === false && ended_at`, the complement of `ended` at `viewer/app/chat.js:221`).
  - **At least one live lead:** history is `{ status: 'partial', source, reason: 'as-of', as_of }`. `as_of` is the ISO string of the smallest `lastRead` among `hub.transcripts.get(`${snapshot.machine}/${session.name}`)`. It is left out if any entry is missing or its `lastRead` is not finite. The items are still returned.
  - **No live lead:** the existing `complete` / truncated `partial` result is unchanged (`:166`).
  - No machine call, transcript read, cache or cache iteration was added, and the `unavailable` paths are untouched.
- `viewer/app/project-lead-overview.js:274`: the byte guard now sets `result.history = { ...history, status: 'partial' }`, so `source`, `reason` and `as_of` survive trimming.
- `protocol/app/project-lead.md:105`: one sentence after "or link the thread's `url`.": "When the thread has a live lead, its recent messages come back `partial` with `reason: "as-of"` and `as_of`, the time the hub last read them, and may be behind." Same line, so existing `project-lead.md:105` citations still hold.
- `docs/guide/assistant-and-project-lead.md:77`: added "For a thread whose lead is still working, those messages may be a little behind." `:79` `Source:` now cites `viewer/app/project-lead-overview.js:126-167` (was `100-157`).
- `docs/guide/README.md`: **not changed.** CONTRIBUTING.md:43 requires the guide's matching entries and its index to be updated when what a user can do changes. No question was added or renamed. The index note for "What can a project lead do?" ("Includes the quick thread read for busy threads.") is still accurate, so the rule does not require an index edit.

## Tests (`viewer/test/app-project-lead-parity.test.js`, via the patch below)

Added a helper at `:1179`: `asOfHistory(hub, thread, source)` builds `{ status:'partial', source, reason:'as-of', as_of:<ISO of the lead's store entry lastRead> }`.

Existing assertions changed from `complete`/`partial` to `asOfHistory(...)`. Every fixture lead is live, so all of these now expect the as-of shape:

| Test | Line | Was |
|---|---|---|
| 3 (warm) | 1310 | `{ status:'complete', source:'compact' }` |
| 3 (stalled route) | 1319 | `{ status:'complete', source:'compact' }` |
| 10 | 1482 | `{ status:'complete', source:'full' }` |
| 11 | 1496 | `{ status:'complete', source:'compact' }` |
| 12 | 1508 | `{ status:'complete', source:'full' }` |
| 14 | 1534 | `{ status:'complete', source:'compact' }` |
| 15 | 1547 | `{ status:'partial', source:'compact' }` (a live lead now reports as-of, still partial) |
| 18 (warm) | 1604 | `{ status:'complete', source:'compact' }` |
| 19 (warm) | 1629 | `{ status:'complete', source:'compact' }` |
| 19 (plain) | 1639 | `{ status:'complete', source:'full' }` |

Test 1 asserts only `status === 'partial'`, which still holds, so it is unchanged.

New tests:

- **24** (`:1743`): live lead, cached page, transcript advanced.
  - Uses an injected `hub.now` clock. It warms the compact gzip page through the real chat route, then the fake machine appends `second message` with a new `gen` and no page poll, and the clock moves 1 s.
  - The overview makes no transcript request and returns only `first message`.
  - `history` deep-equals `{ status:'partial', source:'compact', reason:'as-of', as_of:'2026-12-01T10:00:00.000Z' }`, which is the store entry's `lastRead`, not "now". This is the verifier's probe shape.
- **25** (`:1763`): ended lead (`live:false`, `ended_at`), same cached page. Gives `{ status:'complete', source:'compact' }` with no `reason` or `as_of`, and `lead_live:false`.
- **26** (`:1777`): live lead, no readable time.
  - (a) Non-finite variant: `lastRead = undefined`. The real proof still passes because it checks the parsed object, and the result is `{ status:'partial', source:'compact', reason:'as-of' }`.
  - (b) Missing store entry: the proof itself needs the entry, so the narrowest stub wraps the real `isDynamicProofCurrent`. It deletes the `hub.transcripts` entry only after the real proof returns `true`, like an eviction landing in between. The test asserts that the real proof passed once. The result has the same shape with no `as_of`, and the items are still returned.
- **27** (`:1804`): byte guard on a live thread. Lowers `LIMITS.responseBytes` to 300 bytes under the base response. The guard drops recent items (`omitted.recent >= 1`), and `history` still deep-equals the as-of shape with `reason` and `as_of`.

Check Once Built #1 test 3 still passes. The cold call returns the waiting IDs and the `not-loaded` marker within the deadline. The fresh call returns the recent messages, now marked partial as-of because the lead is live. All budgets are injected, with no real multi-second waits.

## Validation

`npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js` on `549ae336` with the test patch applied:

```
exit 0
1..306
# tests 324
# suites 1
# pass 324
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 48258.355457
0                     <- count of 'not ok' lines
ok 159 - thread-overview 3. stalled history returns waiting IDs in time, and the thread page gzip compact read then supplies recent messages
ok 180 - thread-overview 24. a live lead's cached page is partial as of the hub's last transcript read after the transcript advances
ok 181 - thread-overview 25. a cached page whose lead has ended stays complete with no as-of time
ok 182 - thread-overview 26. a live lead with no readable transcript read time is partial as-of with no time
ok 183 - thread-overview 27. the byte guard keeps the as-of reason and time on a live thread
```

Parity file alone after the change: `# pass 43`, `# fail 0`.

## Break-it checks (parity file, each break then restored with `git checkout`)

| Break | Result |
|---|---|
| B1: live branch disabled (`if (live.length)` → `if (false)`) | exit 1, 11 fail: tests 3, 10, 11, 12, 14, 15, 18, 19, 24, 26, 27 |
| B2: `as_of` always "now" (`history.as_of = new Date(hub.now()).toISOString()`, no finiteness check) | exit 1, 11 fail: tests 3, 10, 11, 12, 14, 15, 18, 19, 24, 26, 27 |
| B3: ended sessions counted as live (drop the `ended` exclusion) | exit 1, 1 fail: test 25 |
| B4: byte guard drops reason and time (`{ status:'partial', source: history.source }`) | exit 1, 1 fail: test 27 |

## Test patch for the sub-lead

- Unified diff of `viewer/test/app-project-lead-parity.test.js` only, gzip -9 then base64.
- It applies with `git apply` on `549ae336397f12e960f1697728ce2a189987ac77`. The test file is unchanged from `cd95e200a` there, so it also applies on the report commit.
- Resulting file sha256: `66e520498d4b9acea64d02ac13ae02a78d8f127551c8b70393524fd4e7d70ce4`. That check was run inside a fresh copy.

```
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
```

Apply: `base64 -d < patch.b64 | gunzip > test.diff && git apply test.diff && sha256sum viewer/test/app-project-lead-parity.test.js`.

## Could not do

- I could not commit the test file myself (see Commits). The sub-lead needs to commit it from the patch above.
- Checks ran in fresh isolated copies, so I could not run `git diff` against earlier commits there because the history is shallow. Instead, I checked the two retyped docs by byte count: +161 for `project-lead.md` and +81 for the guide, exactly the added sentences. I also compared every number and line reference in both files with the originals. That comparison caught the `thread.js:2599` slip, which commit `549ae336` fixes.

## Choices

- `viewer/app/project-lead-overview.js:159`: a lead counts as live unless `live === false && ended_at`, which is the exact complement of `ended` at `chat.js:221`. The brief's literal `live !== false && !ended_at` differs only for odd states, such as `live:false` with no `ended_at`. I followed "match how chat.js decides ended" because it marks more history as-of, never less. Test 25 covers the normal ended state.
- `viewer/app/project-lead-overview.js:159-165`: when a lead is live, the as-of mark replaces the truncation mark. The result is `partial` either way, and the brief's shape has no field for truncation.
- Test 26 covers both the non-finite `lastRead` case and a missing store entry. It builds the missing entry by deleting it only after the real proof passes, which is narrower than stubbing the proof.
- Test 24 uses an injected `hub.now` clock and advances it 1 s, so `as_of` is shown to be the store entry's `lastRead` and not the call time.
- `docs/guide/README.md` was left unchanged (see Changes for the CONTRIBUTING.md:43 reasoning).
- The test file went to the sub-lead as a patch, using the brief's fallback, rather than as a retyped whole-file write.
