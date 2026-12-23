# R1a: overview deadline, in-memory cache proof, test hygiene

Remediation 1, gaps 1, 2 and 7. Worker branch `wc-11075c7c41de-w5`.

## Commit status

| File | Commit | State |
|---|---|---|
| `viewer/app/project-lead-overview.js` | `172ac414` | committed |
| `viewer/app/chat-cache.js` | `a25ab048` | committed (export only) |
| `viewer/app/project-lead-actions.js` | `67a37fcb` | committed |
| `viewer/app/routes.js` | — | **not committed**: the full-file `wheelchair_edit` (134 KB) failed with "Wheelchair tool unavailable"; asked the lead how to land it |
| `viewer/test/app-project-lead-parity.test.js` | — | **not committed** (≈78 KB file, same limit expected); asked the lead |

The uncommitted change was verified in checks by applying it as a patch on top of `67a37fcb`. Expected sha256 after it is applied: `routes.js` `30b75cde93c101d7bf8cfb94a8d1bade9cd79e43d4c28851192ef0f750edab9f`, test file `2cf8dc119e77abc596d22b7f3f564bc4fd04b9044bb3ef1c0a4305fb25c094f9`. Each committed file's sha256 was checked against the patched file the check produced, and all matched.

## Changes

- `viewer/app/project-lead-overview.js`
  - `:151-164`: one status deadline (`statusBudgetMs`, still injectable) shared by every plan-status lookup. `raceStatus` races `views.currentStatus` with `within` and returns a fallback on timeout or error. `listThreads` gets `currentStatus: (target) => raceStatus(target, { list: true }, null)` (`:158`). `threadRow` gets the same raced function, falling back to `summary.last_status` (`:164`) as before.
  - `:96-108`: `cachedHistory` validates in memory only: (a) the entry has not expired (`:101`); (b) the unlocked snapshot `overview` already read is the very object `entry.deps.threadRef` holds, deref'd when it is a `WeakRef` (`:104`); (c) `isDynamicProofCurrent(...)` from chat-cache, still inside `within` for `timed-out` (`:105-106`). Any failed check gives `unavailable` / `stale`. It no longer calls `validateCachedEntry`, `sessionChatItemsWithProof`, `sentInputs` or `hub.call`.
  - `:253`: exports `HISTORY_BUDGET_MS` and `STATUS_BUDGET_MS` for the default-budget assertion.
- `viewer/app/chat-cache.js:631`: exports `isDynamicProofCurrent`. `validateCachedEntry` is no longer imported anywhere outside chat-cache.js (grep: only its own `conditionalChat` and a comment in `app-chat.test.js`), so its export was replaced, as decision 3 allows.
- `viewer/app/project-lead-actions.js:131-134`: in `dispatch`, `thread-overview` returns before `withActionFence`, the same way memory actions do. It still runs `hub.withThread(source.id, () => memory.admittedAgent(...))` and then `runAction(hub, input, current.thread, deps)`. No other action's path changed.
- `viewer/app/routes.js` (`listThreads`, at the old `:1197`; pending commit): `planStatus` is `null` without a slug; otherwise `options.currentStatus(current)` when that option is given, else the unchanged `require('./views.js').currentStatus(hub, current, { list: true })`. The default path is unchanged.
- `viewer/test/app-project-lead-parity.test.js` (pending commit):
  - A shared `settleWithin(promise, ms)` helper, so a regression fails at a deadline instead of hanging (lesson Lc09aad).
  - Test 1: fixtures scaled to just past each clip limit (questions 600 🎉, title 600 × `😀𝄞`, queues 1,100 🚀, rows 4,100 🌍). Asserts that the input is under 1 MB and that 30 clipped 4,000-character messages of 4-byte characters exceed the 450 KiB guard, so trimming and `partial` are still exercised (the existing `history.status === 'partial'` and `omitted.recent` assertions still hold).
  - Test 3: the real default-budget wait is removed. With the transcript route stalled, the warm overview (injected budgets) still returns `complete` / `compact` within 2 s and makes no transcript request. The defaults are asserted as constants: `HISTORY_BUDGET_MS === 3000`, `STATUS_BUDGET_MS === 2000`, and their sum plus 2 s is under 10 s. The cold-to-warm sequence through the real page route is unchanged.
  - New tests 16, 17 and 18 (mapping below).

## Test mapping

| Brief test | Test name |
|---|---|
| 1. Stalled `views.currentStatus` | `thread-overview 16. a stalled plan-status lookup does not hold back waiting IDs and the history marker`: this thread's lookup never settles; status budget 1000 ms, history 3000 ms; asserts the stub was reached, elapsed < 2500 ms (budgets sum to 4000), waiting IDs and the `not-loaded` marker |
| 2. Pending fenced action | `thread-overview 17. a pending project action holding the action fence does not delay the overview`: holds the fence with `withActionFence`, asserts a fenced `threads` action stays queued while the overview returns in < 2 s, then releases both |
| 3. Gap 2 reproduction | `thread-overview 18. an evicted parsed transcript makes the warm cached page stale with no transcript or sent-spill read`: warms through the real compact gzip page route, deletes the lead's `hub.transcripts` key, then records every `hub.call` route and every `hub.state.readSent` call; asserts `unavailable` / `stale`, the cached page still present, zero `/transcript` routes and zero sent-spill reads |
| 4. Existing tests 1-15 | all pass; test 3 keeps its cold-to-warm sequence through the real page route |

## Validation

Run in a check on `67a37fcb` plus the pending patch:

```
$ npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js test/app-chat.test.js
exit 0
1..297
# tests 315
# suites 1
# pass 315
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 48212.174813
```

Duration of `app-project-lead-parity.test.js` alone:

- Before (`05a86593`): `# duration_ms 5207.905448` (31 tests; overview test 3 alone took 3038 ms, test 1 179 ms).
- After: `# duration_ms 3086.48508` (34 tests). Test 16 waits out its injected 1 s status budget; nothing waits out a production timeout.

## Break-it checks

Each one broke the code once, ran the parity file, then restored it. All 34 pass after the restore.

| Break | Result |
|---|---|
| Overview stops passing `currentStatus` to `listThreads` | test 16 fails: `did not settle within 8000 ms` (33 pass, 1 fail) |
| `thread-overview` goes back behind the fence (`if (false)` on the bypass) | test 17 fails: `did not settle within 5000 ms` |
| `isDynamicProofCurrent` result ignored | test 18 fails: actual `{ status: 'complete', source: 'compact' }` |
| Old `validateCachedEntry` call restored | test 18 fails: actual requests `['/v1/sessions/overview-local-lead/transcript?tail=1']` (the verifier's probe); test 3 fails: actual `{ status: 'unavailable', reason: 'timed-out' }` |

## Could not do

- Commit `routes.js` and the test file: see Commit status. The check environment has no Bash tool and no `wc.js`, and `wheelchair_edit` needs whole-file content; the 134 KB write was refused.

## Choices

- `viewer/app/project-lead-overview.js`: the list lookup and the `threadRow` lookup share one status deadline rather than each getting a full budget, so a stalled status costs at most one status budget in total.
- `viewer/app/project-lead-overview.js`: `raceStatus` takes an explicit fallback (`null` for the list, `summary.last_status` for the row), so a real `null` status is still returned as `null` rather than replaced.
- `viewer/app/project-lead-overview.js`: an expired entry or a snapshot mismatch reports `stale`, like a failed dynamic proof.
- `viewer/app/chat-cache.js`: the `validateCachedEntry` export was replaced by `isDynamicProofCurrent`, because nothing else imports it.
- `viewer/test/app-project-lead-parity.test.js`: test 16 uses a 1000 ms status budget and a 2500 ms bound (well under the 4000 ms budget sum), so it stays stable under load (lesson L393391).
- `viewer/test/app-project-lead-parity.test.js`: test 17 also proves the fence is really held, by checking that a fenced `threads` action stays queued.
