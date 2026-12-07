---
slug: orphaned-test-processes
date: 2026-12-06
implemented-by: "Standard gemini-4-hydrogen workers, integrated by gpt-6.2-sol"
verified-by:
  - round: 1
    lane: gpt-6.2-sol
    checks: gemini-4-hydrogen
  - round: 2
    lane: gpt-6.2-sol
    checks: gemini-4-hydrogen
  - round: 3
    lane: gpt-6.2-sol
    checks: gemini-4-hydrogen
  - round: 4
    lane: gpt-6.2-sol
    checks: gemini-4-hydrogen
---

# Stop orphaned test processes

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| S1. Shared supervisor, normal entry points and explicit viewer selection | this run | `test-support/supervised-run.js:91`, `machine/test/run.sh:1`, `viewer/package.json:6`, `test-support/viewer-node-run.js:49`, `test-support/pick-tests.js` | Runner and picker tests, real npm default/filter/single-file runs, and kill-only-npm checks for both scripts |
| S1. Deadline, status and active test diagnostics | this run | `test-support/supervised-watchdog.js:268`, `test-support/browser-active-reporter.js`, `test-support/detached-preload.js:36` | Buffered stalled-file and active-candidate checks, browser reporter markers, status 124 and clean reporting |
| S1. Caller loss, nested ownership and full-run lock | this run | `test-support/supervised-watchdog.js:229`, `test-support/detached-preload.js:53`, `test-support/full-run.sh`, `test-support/machine-hooks-finalize.sh` | Signal, caller SIGKILL, overlap, nested watchdog, lock-FD, queued-holder and hooks finalization regressions. The lock test waits for the browser share to release before checking the blocked waiter. |
| S1. Browser cancellation and portable CI | this run | `test-support/check-browser-cleanup.js`, `.github/workflows/macos.yml` | Browser probe runs Chromium and Firefox together for ordinary interruption and for paused browser groups after Playwright launcher SIGKILL. The macOS portable suite runs ownership tests. |
| S1. Routine verifier Stop | this run | `test-support/test/verifier-pane-cleanup.test.js:43` | A disposable tmux socket and machine state exercise the existing Stop route. The test observes the deleted checkout and live TERM-resistant child together, then sees the child exit while the unrelated fixture survives. |
| S2. Stop and worktree mock gates | this run | `machine/test/service.test.js:14`, `:1851`, `:2006`, `:4138` | Controlled rejected, early-settled and missing callbacks produce operation diagnostics. |
| S2. HTTP/hub teardown and viewer server helper | this run | `test-support/http-teardown.js:25`, `:61`, `viewer/test/helpers/server.js:98`, `:149`, `viewer/test/app-new-stub.test.js:356`, `viewer/test/server.test.js:1133` | Held active requests close promptly, failed spawn and readiness settle, and stalled response body reads abort. Reported files were checked alone and in groups. |
| S2. Detached tool fixtures, stale recovery and forced cancellation | this run | `test-support/run-dir.js:50`, `:158`, `test-support/process-ownership.js:183`, `test-support/test/run-dir.test.js:139`, `:239`, `viewer/test/wc-tool.test.js`, `machine/test/tool-machine-run.test.js`, `machine/test/commands.test.js:36` | Reaped-leader stale recovery leaves the unrelated group alive even with a stale entry naming its group. A cancelled test cannot strand the registered grandchild. The two tool files and command cases run through the public entry points. |

## Reproductions and historical evidence

The isolated probe ran the original `setImmediate` wait after a synthetic rejection left the callback unset. It performed 213,650 poll turns and used 323 ms of CPU in 299 ms of wall time before the fixture released it. This reproduces the spin mechanism. The historical service test's 9-hour CPU use has no retained trace tying it to either wait.

A loopback HTTP server with a held active response kept the original `server.close()` callback pending at 300 ms. The fixture close helper disposed of the connection in under 1 ms in that probe. The regressions also verify active request disposal in machine and viewer fixture paths. The historical HTTP and concurrent viewer hangs did not recur during ordinary bounded runs. Keep-alive, earlier unclosed hubs and caller loss remain candidate explanations for those historical stalls.

The observed hearth tool-server and tool-script trees match the source launch paths in the table below. An isolated forced-cancellation regression reproduced the condition of a reaped launcher and surviving detached grandchild, including when the test process cannot run teardown. The runner reclaimed the fixture-owned group and preserved an unrelated process. The original processes were outside the verification scope.

| Reported file | Isolated baseline | Confirmed defect or evidence |
|---|---|---|
| `machine/test/service.test.js` | 162 passed in 54.5 s | Unbounded spin and active connection teardown reproduced in controlled fixtures. Historical spin attribution remains open. |
| `machine/test/switch-http.test.js` | 14 passed in 6.1 s | Raw close and delayed fixture responses lacked socket disposal and timer cleanup. The historical stall did not recur. |
| `viewer/test/app-hub.test.js` | 160 passed in 90.6 s | Initialized hubs lacked closure in fixture teardown. The historical concurrent stall did not recur. |
| `viewer/test/app-new-stub.test.js` | 18 passed in 16.0 s | Missing hub close and held proxy requests. Active-response disposal reproduced. |
| `viewer/test/app-command-card.test.js` | 42 passed in 18.4 s | Fixture disposed connections before stopping new accepts. The historical stall did not recur. |
| `viewer/test/app-harnesses.test.js` | 21 passed in 9.9 s | Fixture used raw close. The historical stall did not recur. |
| `viewer/test/app-project-tools-card.test.js` | 20 passed in 15.8 s | Fixture used raw close. The historical stall did not recur. |

See [T3's per-file audit](reports/T3.md) and [T4's launch-path audit](reports/T4.md).

## Detached launch coverage

| Launch paths | Ownership in verification |
|---|---|
| Viewer `wc.js tool check` and stdio helper in `machine/lib/mcp-stdio.js` | Test fixture tracks the CLI. Preload records the detached server and reaper before they run. |
| Machine tool HTTP and `machine/lib/tool-run.js` | Preload records the tool script and reaper. The tool's own cancellation continues to manage its live handles. |
| Command cards in `machine/lib/commands.js` and direct command fixtures | Preload records groups from the parent Node process even when the child environment is filtered. The command runner keeps its normal persisted group and cancellation state. |
| Aside turns, project/Git paths, harness installation, tool launch, hook timing, and other audited Node spawn paths | Detached launches in the supervised run use the shared preload. The source call sites and existing owners are listed in T4. |
| Playwright browser launchers | Registered Chromium and Firefox groups are inspected through the run registry. Both ordinary interruption and launcher SIGKILL were checked. |
| Verifier pane and screen/systemd paths | The pane fixture uses a private tmux socket and fake systemd commands. Screen scope behavior remains independently owned by its isolated fixture state. |

## Deviations from plan

The initial browser deadline was 20 minutes. Recent passing full browser runs took 1,024 and 1,493 seconds, and standalone uses two workers while full runs can use six. Both paths use the same 60-minute deadline to cover the measured full runs and the projected standalone runtime. Viewer Node stays at 15 minutes and the smaller suites stay at 10 minutes. The machine suite now uses 20 minutes after the 15-minute deadline expired with Try still active in the first full run. A standalone all-spec timing at two workers was estimated from full-run evidence.

The ready commit was `c5a38d087`. The branch integrated current `origin/main` at `43ff7dd6a` before verification. The merge required no manual conflict resolution. All change-specific session behavior is in regression fixtures.

## Routers

The root and viewer routers and CONTRIBUTING now name the supervised verification commands and link the runner paths. The test picker retains its suite and file selection with supervised Node invocations.

## Validation evidence

| Command | Result | Wall time |
|---|---|---|
| `node test-support/supervised-run.js --timeout-ms 600000 --label runner-tests -- node --test test-support/test/{supervised-run,full-run,pick-tests,node-concurrency,verifier-pane-cleanup}.test.js` | Exit 0, 64 passed | 74 s |
| `node test-support/supervised-run.js --timeout-ms 600000 --label run-dir -- node --test test-support/test/run-dir.test.js` | Exit 0, 12 passed | 1 s |
| `bash machine/test/run.sh machine/test/{service,switch-http,tool-machine-run}.test.js` | Exit 0, 202 passed | 67 s |
| `bash machine/test/run.sh machine/test/commands.test.js` | Exit 0, 41 passed | 9 s |
| `bash machine/test/run.sh machine/test/tool-machine-run.test.js` | Exit 0, 14 passed | 8 s |
| `npm --prefix viewer test -- test/{app-hub,app-new-stub,app-command-card,app-harnesses,app-project-tools-card,wc-tool,server}.test.js` | Exit 0, 328 passed | 91 s |
| `npm --prefix viewer test -- test/wc-tool.test.js` | Exit 0, 15 passed | 8 s |
| `npm --prefix viewer run test:browser -- browser.spec.js` | Exit 0, 122 passed | 61 s |
| `node test-support/check-browser-cleanup.js` | Exit 0, ordinary and launcher-SIGKILL cleanup passed | 8 s |
| `bash machine/test/run.sh machine/test/service.test.js` | Exit 0, 174 passed | 65 s |
| `bash machine/test/run.sh machine/test/switch-http.test.js` | Exit 0, 14 passed | 6 s |
| `npm --prefix viewer test -- test/app-hub.test.js` | Exit 0, 160 passed | 86 s |
| `npm --prefix viewer test -- test/app-command-card.test.js` | Exit 0, 42 passed | 16 s |
| `npm --prefix viewer test -- test/app-new-stub.test.js` | Exit 0, 19 passed | 12 s |
| `npm --prefix viewer test -- test/app-harnesses.test.js` | Exit 0, 21 passed | 11 s |
| `npm --prefix viewer test -- test/app-project-tools-card.test.js` | Exit 0, 20 passed | 17 s |
| `npm --prefix viewer test -- test/server.test.js` | Exit 0, 51 passed | 19 s |

The standalone command-card check had one transient fixture error in the first run under parallel load. The same command then passed 42/42 twice and the grouped run passed 328/328. The rechecks used the same test code.

The isolated browser probe reported both variants returning 143 with both owned groups gone. In the forced variant it confirmed both launchers were dead while the two paused browser groups remained alive during shutdown admission. The separate verifier-pane check passed by itself and as part of the 64 runner tests.

Confirmatory tests used loopback listeners, isolated state and private tmux sockets. The final checks put rejecting systemd command shims and a no-op logger on PATH, while fixtures with more specific shims retained them.

```text
check-browser-cleanup: normal ok (chromium pgid=1035938, firefox pgid=1036015, groups=2, exit=143)
check-browser-cleanup: launcher-sigkill ok (chromium pgid=1038476, firefox pgid=1038495, launchers=1037734,1037742, groups=2, exit=143)
{"probe":"old setImmediate wait after rejected operation","observed":"fixture operation rejected before assigning release","elapsedMs":299,"cpuMs":323,"turns":213650}
{"probe":"held response during baseline close","baselineStillWaitingAfterMs":300,"fixedCloseMs":0}
```

## Known gaps / residual risks

- Local verification used Linux on hearth. macOS coverage is wired into CI. The local evidence does not establish the macOS result.
- The historical socket and concurrent viewer stalls remain unconfirmed as causes of the old processes. The controlled probes reproduced the underlying spin, active HTTP teardown and detached descendant mechanisms.
- The plan accepts simultaneous SIGKILL of the watchdog and everything that owns its cleanup. Run deadlines and isolated ownership still cover the tested caller-only cancellation paths.

## Remediation round 1

The GPT verifier checked `87df75ee1c15376acbd80c43bfd95fa808799243` against `43ff7dd6a0daf6193ac13072a083ce24caee880d`. All nine Spec commands passed. It reported six gaps in edge-case ownership, interrupt status, preload quoting, zombie-aware assertions and fixture teardown or startup. The full findings and briefs are in [REMEDIATION-1.md](REMEDIATION-1.md).

- Detached and command groups retain a verified lifetime anchor before the launch gate releases the payload. This closed the filtered-environment Linux and forced-`ps` regressions. Cleanup snapshots live identities before TERM and retains an interrupt status if a successful command's cleanup is interrupted.
- Quoted preload paths support checkouts with spaces. The stale sweep regression uses zombie-aware liveness. Timeout output distinguishes a completed file's post-run stall from an initial startup stall.
- Closed the restarted Hub and ran an instrumented fixture with zero unclosed hubs and zero timers. The two transient app-hub cases passed 30 bounded concurrent repetitions. Their creation status is now checked at the request boundary, and the original intermittent trigger is still unconfirmed.
- The first combined acceptance run failed after a test-owned port was claimed before the atomic-write fixture could bind. That test now uses the existing isolated startup path and its retry behavior, then kills its own server after the injected hook fires.

The starter reran 41 raw and 41 supervised ownership tests, the forced-`ps` probe, 70 runner tests, 12 run-dir tests, 202 machine tests, 41 command tests, 55 server and port-retry tests, three focused hub tests, and both real browser cancellation modes. All passed. The forced-`ps` simulation supplements the Linux checks. Native macOS execution remains a CI check.


## Remediation round 2

The second verifier checked `f4b47124a4bdece816cf92f9f522361faa62c319`. All nine Spec commands and all reported files passed. It reproduced one surviving ownership gap when a TERM handler started an ordinary child and exited after the pre-TERM snapshot. The failure and brief are in [REMEDIATION-2.md](REMEDIATION-2.md).

The anchor now publishes readiness after setting TERM to be ignored. The watchdog retains the live identity through the forced cleanup, and proceeds immediately if only the anchor remains. It waits for actual group cessation after KILL.

Four isolated probes covered a suite or detached launcher on Linux with a filtered child environment and on the forced-`ps` backend with inherited environment. Every baseline probe returned 143 while its child remained live. After the fix, every probe returned 143 in 460–678 ms with its child gone and no cleanup error. The repeat passed 74 runner tests, 14 run-dir tests, and both real browser cancellation variants.


## Remediation round 3

The third independent check on `d523e8c1bb391fa47931f84d3f562111685b0c4c` confirmed the previous repairs, including 16 late-child probes and four quick clean exits. It identified a separate filtered-fork gap, a Unix socket path length failure under deep fixture state and three outdated verification pointers. See [REMEDIATION-3.md](REMEDIATION-3.md).

The fork wrapper passes the specific supervision preload and registry through a filtered environment while preserving caller options. Both Linux and forced-`ps` probes confirmed a recorded group before the payload and no live descendant after exit 0. The Stop fixture places its socket in a private short run-dir base with a bounded cleanup command. The starter reran the supervised ownership and Stop subset under a deliberately deep private TMPDIR, with 49 tests passing. The three setup pointers now locate the port, cache and state flags in the shared helper.


## Remediation round 4

The verifier checked `e135fcae73efd9a4a677ef41a7ffcf8aeec586b7`. Explicit-argument filtered fork, short socket paths and corrected pointers passed. See [REMEDIATION-4.md](REMEDIATION-4.md) for the remaining native fork cases and fixture failures.

The detached fork keeps native `execArgv` handling, accepts null or omitted argument arrays, and runs the supervision preload before caller preloads. Both fork and spawn share overload detection. The starter repeated 51 supervised ownership checks. Focused proc and forced-`ps` probes confirmed registration and absence of live descendants on return.

A connect-only trace of the deep-TMPDIR verifier Stop test showed no host D-Bus connection after setting both bus addresses to unreachable private paths. The idle-usage fixture now waits for a child's atomic readiness record within a 1.5-second probe budget and checks that status responds before the probe settles. The affected Firefox fixture removes routes before stopping its server. The focused timeout and five Firefox repetitions passed, along with the worker's standalone service, grouped machine and 122-case browser runs.


## Independent check 5 and first full run

The fifth verifier checked `9f13947f49712fbb3d28a5e507c76e4a4c30bc4a`. All nine Spec commands and all named standalone files passed. Both uniform process-identity checks (Linux `/proc` and simulated `ps`) passed native fork argument and preload-order coverage, enforced registration before payload, and returned without live descendants. The deep private TMPDIR Stop check passed. Its connect trace showed the private tmux socket and disabled fixture bus address.

An adversarial probe deliberately mixed a JavaScript-mocked `ps` watchdog with a descendant reporting native `/proc` identities. The probe left that fixture descendant live until independent cleanup. PLAN.md records this as an accepted rare path because the two uniform backends passed and the mismatch requires different process-table mocks in different processes.

The first full run checked the same commit and recorded these exits.

```text
commit 9f13947f49712fbb3d28a5e507c76e4a4c30bc4a
suite viewer-browser exit 1 seconds 1212
suite viewer-node exit 1 seconds 337
suite machine exit 124 seconds 905
suite test-support exit 0 seconds 86
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 15
suite install exit 0 seconds 39
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

The browser exit came from Chromium `browser.spec.js:2158`, where `page.waitForFunction` reached the 30-second test timeout. Verifier 4 observed the same failure on the comparison commit. The branch introduced the viewer project-read failure and five machine errors where a missing executable surfaced as a shell exit. Try also exceeded its short metadata fixture deadline before reaching the intended Git operation. The machine watchdog returned status 124 while `machine/test/try.test.js` was still active. See [REMEDIATION-5.md](REMEDIATION-5.md) for the exact retry commands.

## Remediation round 5

The intentional 25,000-row project read now has a two-minute request bound and a rejection observer. Its poll responsiveness assertion remains in place, and teardown aborts and awaits the scan. The worker passed the full 101-test file and the starter's targeted repeat passed in 45.4 seconds.

The standalone machine runner, full runner and picker now use a 20-minute machine deadline. Guarded startup can reuse the verified anchor identity without a process-table scan. The starter passed all 79 supervised runner tests and 14 run-dir tests after those changes.


Detached spawn now preserves native startup failures for missing or non-executable commands and custom shells. Launchable and uncertain targets remain gated. The focused regression checked its exact PID's registration before payload execution for test-owned programs reached by empty and relative PATH entries, caller cwd, configured shells and symlink traversal. A separate controlled fallback probe verified registration and cleanup when the native call unexpectedly started.

The Try fixture for optional ancestry now isolates the required Git responses from its 200 ms policy check and asserts the target is available. The two slow-path fixtures use a wider metadata startup allowance while their shims still trigger the intended timing difference. The starter's repeat passed 39 supervised ownership tests, all four focused Try cases and 108 tests in the other four affected machine files. One openbox test skipped because openbox is installed on the host. The whole five-file command remains the independent re-verification gate.


## Independent check 6

The verifier checked `5166e9bb557edaa0c585b64babb20aa1caf4100c` and passed the full five-file machine retry in 755 seconds, with 221 passes and one host-conditional openbox skip. The 101-test project-lead retry passed. Its large project-read test took 70.1 seconds and confirmed the list poll finished first. All named historical files passed individually. The runner, picker, concurrency and verifier-pane Stop command passed 81 tests after the verifier corrected its local tmux shim.

Eight Spec commands exited 0. The browser Spec command recorded 120 passes and two timeouts in the all-graphs arrow check. Chromium showed the same readiness timeout on the comparison commit. Firefox hit the same primary Playwright test deadline on both commits, with different secondary navigation errors. Both separate browser process cleanup modes passed.

Native comparisons exposed missing-interpreter and explicit-undefined-PATH cases returning a shell exit instead of native startup errors. Missing cwd used wrapper error metadata, and a valid launch ignored a caller-supplied `argv0`. See [REMEDIATION-6.md](REMEDIATION-6.md). PLAN.md accepts a separate deliberately engineered executable replacement race between the preflight and native call. A returned live child still enters verified cleanup.


## Remediation round 6

Detached test launches now match native startup errors for the known missing-interpreter and invalid-cwd fixtures and for a missing command when the caller passes an enumerable own `PATH: undefined`. Executable-header inspection is bounded and ambiguous inputs stay gated. When a caller supplies `argv0`, the gate applies it to the target after registration. A successfully gated child's wrapper remains the direct spawn reflected in the ChildProcess handle. The payload observes the supplied argument and the isolated fixture confirmed startup hooks stay disabled in the intermediary Bash invocation.

The starter passed 41 supervised ownership tests and four focused machine Try tests after these changes. The ownership checks compare native error data, verify the exact group's presence before payload, and confirm cleanup on normal exit. Details and the worker's seven focused checks are in [R6-spawn.md](reports/R6-spawn.md).


## Independent check 7

The verifier checked `e6bdd981c1d948671b353a0cc2369b501ec0b7b1`. All nine Spec commands and all seven reported files passed. The runner and verifier Stop check passed 83 tests, grouped machine and viewer checks passed 202 and 328, browser Spec passed 122, and both browser cancellation checks passed. The three retained full-run retries passed, including 101 project-lead cases and 221 machine cases with one host-conditional skip. The five-file machine repeat took 558 seconds. Absolute and PATH-resolved missing-shebang, missing cwd, and explicit undefined PATH returned native errors with no assigned PID. Valid executable and script controls confirmed registration on entry. The requested `argv0` and argument boundaries survived the gate.

An isolated held-start probe returned HTTP 200 on a fresh loopback connection after fixture teardown began in each of the service and switch HTTP helpers. The comparison commit reproduced both. It showed that waiting for pending starts delayed listener closure. S2 requires listener closure before draining remaining work. See [REMEDIATION-7.md](REMEDIATION-7.md).


## Remediation round 7

Both machine HTTP fixtures now close their listener and dispose active sockets before draining pending starts. They retain the fixture PATH until the drain settles. The context-restart fixture also uses the bounded close helper. Each new regression holds a test start in `createWorktree`, checks that the listener closes immediately, verifies a fresh loopback request is refused while the start is still held, and verifies the original HTTP request settles. Both release the callback on every path and check the environment is restored after startup cleanup.

The starter independently reran both files in one supervised command. All 190 tests passed in 62.8 seconds, including both new regressions. See [R7-http.md](reports/R7-http.md).


## Independent check 8

The independent verifier passed `13eb03c4d0ff620104aad932ee741ba1818495ae` on Linux. All nine Spec commands and all seven reported standalone files passed. The runner group passed 83 tests, grouped machine and viewer checks passed 204 and 328, and browser Spec passed 122. Both browser cancellation paths returned 143 with the owned browser groups gone. In the ordinary verifier Stop check, the checkout disappeared while the supervised child was still live, and cleanup stopped it within the fixture deadline. Native launch probes confirmed the startup diagnostics, registration before payload, and the caller-supplied `argv0`. The retained project-lead, five-file machine and Chromium arrow retries all exited 0.

The held-start probes independently recorded `ECONNREFUSED` for fresh loopback connections and `UND_ERR_SOCKET` for requests active at teardown. Before releasing each fixture callback, the verifier confirmed the fake tools remained active. After release, each test start reached fake tmux, drained, and restored the fixture environment. The same probe on `43ff7dd6a0daf6193ac13072a083ce24caee880d` accepted a new connection in both fixtures.

## Full verification for the push

```text
commit 13eb03c4d0ff620104aad932ee741ba1818495ae
suite viewer-browser exit 0 seconds 1055
suite viewer-node exit 0 seconds 278
suite machine exit 0 seconds 698
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 15
suite install exit 0 seconds 37
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```


The full runner exited 0 on the independently verified commit, with every suite reporting exit 0. The machine suite passed 1,290 tests with two skips. Viewer Node passed 1,770, including the large project-read case in 39.0 seconds. Browser tests passed 2,729 with 47 skips, and the earlier arrow timeout did not recur. The original full-run failures are retained above for audit.

The earlier verification 4 setup reached the host user D-Bus and fetched npm update metadata before its isolation adjustments. Subsequent checks used private bus addresses and offline npm. Destructive process signals exercised identified fixture-owned processes only. Native macOS coverage remains a CI check.

## Pull request verification

The first macOS CI run exposed four portability failures. The repair uses privileged mode only for internal gate and anchor shells, runs the descriptor and nested-watchdog fixtures without requiring macOS to provide flock, and compares the unusual working-directory input against a native launch of the running Node executable. Independent Linux verification passed all 70 targeted checks, both no-flock cases, and the caller-shell startup probe.

The first Linux full rerun hit the existing Chromium arrow timeout and two additional fixture failures. The screen test now allows time for the fake display tools to start before the existing five-second openbox readiness deadline. The board test waits for the drag source and target to be visible after refresh. Both repairs preserve the functional assertions. An independent check passed the complete screen and board files and the focused Chromium arrow test in isolation.

Full-run result for the final repair:

```text
commit 83258795e574b8fb5a3782fa5a2a153277be3529
suite viewer-browser exit 1 seconds 1183
suite viewer-node exit 0 seconds 424
suite machine exit 0 seconds 745
suite test-support exit 0 seconds 80
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 15
suite install exit 0 seconds 36
suite sudo-helper exit 0 seconds 8
suite secret-helper exit 0 seconds 35
```

Only the Chromium all-graphs arrow test failed, at its 30-second Playwright timeout. The same test and timeout reproduced on the comparison commit `43ff7dd6a0daf6193ac13072a083ce24caee880d`. The full run's `baseline.txt` records the match. The Firefox board and openbox cases passed in this run.
