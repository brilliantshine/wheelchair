# R1b: unconfirmed project-lead card delivery (Remediation 1, gap 3)

Commits: `d82c3631f542e6ca6c11787be7fcb3f55347d3a0` (code), `665b89efd337b6a2775afe071a70bb887e1f2b47` (tests), then this report.

## What changed

### `machine/lib/native/tools.js`

- `machine/lib/native/tools.js:600`: new `projectLeadCardDelivery(body, signal, send)`, placed right after `projectLeadCardResult` (`:584`). It awaits `send()`. If that throws and the session `signal` has **not** been aborted, it returns `JSON.stringify({ ok: false, status: 'unconfirmed', card: <body.card for resolve/retract, else null>, delivery_id: body.delivery_id })`. If the session signal has been aborted, it rethrows the original error.
- `machine/lib/native/tools.js:620-624`: `dispatch` is now a thin front. For `shape === 'project-lead-card'` (`:621`) it routes the request through `projectLeadCardDelivery`. Everything else calls `relay` directly. `relay` (`:624`) is the previous `dispatch` body, unchanged. The wrapper therefore covers in one place:
  - the non-ok status check that throws `unconfirmed tool request` for 500/502/503/504;
  - fetch rejection, including the `AbortSignal.timeout` deadline;
  - the `oversize tool response` throw;
  - `JSON.parse` failure.

  A 400/403/404/409/422 answer still takes the existing `cardOrCompareRefused` path and returns `{ ok:false, status:'refused', reason }`. Other routes, modes and shapes call `relay` as before. The inner shell-authorization call still goes through `dispatch` with no shape, so its behaviour is unchanged.

### `machine/test/project-lead-delegation.test.js` (extended only)

- `:838` **new** `native project-lead wheelchair_card answers unconfirmed, not a tool failure, when the relay cannot prove delivery`
- `:876` **new** `native project-lead wheelchair_card still throws when the session shuts down mid-request`
- `:889` **new** `an ordinary lead wheelchair_card answered 503 still throws unconfirmed tool request`
- `:968-972` **extended** the delegated follow-update test (`:933`, real `MachineService` with the fake hub). After the successful resolve it closes the fake hub and resolves again. The machine's synchronous relay then answers 503, and the native result must be `{ ok:false, status:'unconfirmed', card:'q-del', delivery_id }`.

## Test mapping (brief item → test)

| # | Brief item | Test, line |
|---|---|---|
| 1 | Resolve answered 503 → unconfirmed with target and delivery_id, no `resolved` claim | `:838` test, `:850-853` (deepEqual on the full object plus `Object.hasOwn(resolve, 'resolved') === false`) |
| 2 | Retract answered 502 → same shape with its target | `:838` test, `:854-855` |
| 3 | Question answered 500 → unconfirmed, `card: null`, its delivery_id | `:838` test, `:856-857` (also needs answered 504, `:858-859`) |
| 4 | Request deadline fires (fake fetch rejects with a `TimeoutError` DOMException, as `AbortSignal.timeout` does; no real timer) → unconfirmed | `:838` test, `:861-863` |
| 5 | Session `signal` aborted → still throws | `:876` test: fetch aborts the session controller and throws its reason; asserts rejection with `AbortError` |
| 6 | Ordinary lead `wheelchair_card` answered 503 → still throws | `:889` test: rejects with `/unconfirmed tool request/` |
| 7 | Real `MachineService` + fake hub made unreachable → native result unconfirmed, not thrown | delegated follow-update test `:933`, extension `:968-972` |
| (extra) | Non-JSON body and body over the 512 KiB cap → unconfirmed; 404 refusal keeps `refused` shape | `:838` test, `:865-873` |

## Break-it checks

Each break was applied with `sed` to a disposable copy of `tools.js` and then restored. The five relevant tests were run each time (`--test-name-pattern='unconfirmed|shuts down|ordinary lead|later ordinary turn'`):

```
== A: no wrapper            (deleted the `if (shape === 'project-lead-card') return projectLeadCardDelivery(...)` line)
ok 1 - native project-lead wheelchair_card reports posted, queued, resolved, retracted, already-recorded and unconfirmed only from the answer
not ok 2 - native project-lead card posts a question in a delegated follow update with the stamped id, is refused read-only, and resolves in a later ordinary turn
not ok 3 - native project-lead wheelchair_card answers unconfirmed, not a tool failure, when the relay cannot prove delivery
ok 4 - native project-lead wheelchair_card still throws when the session shuts down mid-request
ok 5 - an ordinary lead wheelchair_card answered 503 still throws unconfirmed tool request
== B: no session-abort rethrow   (deleted `if (signal.aborted) throw error;`)
ok 1 - ...
ok 2 - ...
ok 3 - ...
not ok 4 - native project-lead wheelchair_card still throws when the session shuts down mid-request
ok 5 - ...
== C: wrapper for every shape    (`if (shape === 'project-lead-card')` → `if (true)`)
ok 1 - ...
ok 2 - ...
ok 3 - ...
ok 4 - ...
not ok 5 - an ordinary lead wheelchair_card answered 503 still throws unconfirmed tool request
== restored
ok 1 … ok 5
```

Break A catches items 1–4 and 7, break B catches item 5, and break C catches item 6. The break-it run used a trimmed prototype of test `:838` (the 503 and timeout cases). The committed version adds more cases to that test and changes no assertion the break relied on.

Integrity of the rewritten test file: the edit tool writes whole files. I deleted exactly my added lines (the `:838-894` block and the `:967-972` insertion) from a copy. Its sha256 then equalled the base file's (`c90bcaed…49315`), so nothing else in the file changed. For `tools.js`, `node --check` passes. The line count is the base 838 plus the 17 added lines (855).

## Validation

```
$ node --test machine/test/native-runner.test.js machine/test/project-lead-delegation.test.js > $d/log 2>&1; echo "exit $?"; tail -n 12 $d/log
exit 1
1..117
# tests 117
# suites 0
# pass 114
# fail 3
# cancelled 0
# skipped 0
# todo 0
# duration_ms 12470.070964
400:not ok 67 - isolated verification requires a pinned detached checkout and a locally enrolled sandbox
426:not ok 69 - isolated checks use only the exact enrolled revisions across repositories
573:not ok 91 - standalone lead-started non-Codex verifier receives sandbox-verifier and wheelchair_check when sandbox is configured
```

All three failures have the same cause: the worker check tool already runs inside `bwrap`, and these tests start a nested `bwrap`:

```
bwrap: Creating new namespace failed: nesting depth or /proc/sys/user/max_*_namespaces exceeded (ENOSPC)
```

They exercise the sandbox check path, not card dispatch. Please re-run them on the host.

Per-file runs:

```
$ node --test machine/test/project-lead-delegation.test.js   → exit 0
# tests 26  # pass 26  # fail 0
ok 18 - native project-lead wheelchair_card reports posted, queued, resolved, retracted, already-recorded and unconfirmed only from the answer
ok 19 - native project-lead wheelchair_card answers unconfirmed, not a tool failure, when the relay cannot prove delivery
ok 20 - native project-lead wheelchair_card still throws when the session shuts down mid-request
ok 21 - an ordinary lead wheelchair_card answered 503 still throws unconfirmed tool request
ok 24 - native project-lead card posts a question in a delegated follow update with the stamped id, is refused read-only, and resolves in a later ordinary turn

$ node --test machine/test/native-providers.test.js   (also loads native/tools.js; extra coverage)  → exit 0
# tests 31  # pass 31  # fail 0
```

## Could not do

- I could not run the three bwrap-dependent `native-runner` tests here (nested namespace refused). The lead or verifier should re-run them on the host.
- I could not diff against the base: the check copy is shallow and does not contain the parent commit. I used the hash check above instead for the test file. For `tools.js`, see the line-count, syntax and test evidence.

## Choices

- `machine/lib/native/tools.js` `projectLeadCardDelivery`: it treats **any** error from the relay as unconfirmed unless the session signal is aborted. This includes a plain network error such as the machine service refusing the connection, not only the three listed triggers. Such an error still cannot prove the card was not delivered, and catching everything kept the handling in one place.
- `machine/lib/native/tools.js` `dispatch`/`relay`: I split the old `dispatch` into a front (`dispatch`) and the unchanged body (`relay`) rather than adding try/catch blocks inside the body. This keeps the handling in one place.
- With a refusal status (400/403/404/409/422), a body that is not valid JSON now gives `unconfirmed` for project-lead cards instead of a throw. This follows the brief's "not valid JSON" rule literally.
- `machine/test/project-lead-delegation.test.js`: the new unit tests sit right after the existing project-lead card result test. I kept the delegated follow-update test's title unchanged and appended the unreachable-hub step to its end. To make the hub unreachable I closed the fake hub, and did not use `setStatus(503)`.
