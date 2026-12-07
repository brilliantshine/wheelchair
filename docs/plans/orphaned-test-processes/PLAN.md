---
slug: orphaned-test-processes
status: verifying
created: 2026-12-06
---

# Stop orphaned test processes

**Idea:** `IDEA.md`. Current paths and hearth evidence are in `MAP.md`.

## Open Questions

None.

## Watch List

Empty.

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| D1 | Fix the test hangs and runner lifecycle in one PR, including verifier-owned commands. | Confirmed thorough scope. | user |
| D2 | Give each suite its own deadline and a bounded shutdown, with the watchdog outside the processes it stops. | A Node timer cannot interrupt synchronous test code and the caller can die without running its traps. | defaulted |
| D3 | Limit live session changes to verifier process ownership. | A verifier can launch commands outside the test runner. A shared tmux server cannot safely serve as the kill boundary. | defaulted |
| D4 | Make the suite watchdog own cleanup of registered detached fixture groups and retain the full-run lock through cleanup. | When the test or full-run shell is killed, its own cleanup cannot finish the job. | review-round-1 |
| D5 | Record verifier ownership before allowing pane work, and route an early DELETE through the pending launch. | Stop and restart can happen before launch publishes the session. | review-round-1 |
| D6 | Give test entry points the suite deadline, with a later full-run backstop for wrapped suites. | The wrapper needs time to report the timeout and finish its post-check. | review-round-2 |
| D7 | Cancel verifier launch preparation without waiting for it to finish normally, and keep the cancelled attempt recorded across restart. | A stuck fetch or a replayed request can otherwise keep or restart work after stop. | review-round-2 |
| D8 | Carry cancellation across the normal app stop path and make the launch recoverable from the first preparation command. | A direct machine DELETE does not exercise the hub's lock or retries, and a fetch can be live before the pane exists. | review-round-3 |
| D9 | Move stopping ad-hoc verifier commands into its own thread. | Collin chose to ship test fixes and runner cleanup here. See the “Stop orphaned verifier commands” follow-up for the session lifecycle work. | idea-change |
| D10 | Run one watchdog per suite through either the full runner or a standalone entry point. | Supersedes D6. One owner can finish cleanup and the machine hooks check before releasing its lock or returning a result. | review-round-4 |

## Spec

```mermaid
flowchart TD
  A[Start the suite under a watchdog] --> B[Run tests and track their child processes]
  B --> C[The suite exits, times out, or is interrupted]
  C --> D[Ask owned processes to exit, then stop any that remain]
  D --> E[Return the test result or report what stopped the run]
```

### S1. Bound normal test runs and shut down their process trees

- Add a shared test command supervisor at `test-support/supervised-run.js`. Use `node test-support/supervised-run.js --timeout-ms <ms> --label <label> -- <command> [args...]` for direct invocation. Use it from `full-run.sh` for each suite, `machine/test/run.sh` for both full and targeted runs, viewer's Node and Playwright npm scripts, and the test picker's Node commands. Update documented verification commands and matching code pointers so the normal standalone and targeted entry points are supervised. Keep Node's file isolation, shell glob expansion, filter arguments, concurrency, and exit status. The viewer Node wrapper supplies the default glob only if there are no explicit file arguments. Verify that passing one file runs only that file and replace the hard-coded script assertion in `node-concurrency.test.js` with coverage of the wrapper's actual invocation. Use stock Node and Bash on macOS and Linux. Standalone viewer scripts must use the public npm process as the cancellation owner. On the POSIX npm path, `exec` the launcher from the script shell so npm is its direct parent, or pass a verified npm owner identity explicitly. Check both npm entry points by killing only npm with a live payload and verifying bounded cleanup. An intentional raw `node --test` outside these entry points bypasses runner supervision.
- Give the supervisor an explicit positive wall-clock deadline, a suite or file label for diagnostics, and a short bounded TERM grace followed by KILL. Start with 20 minutes for Playwright, 15 minutes for each viewer Node or machine suite, and 10 minutes for smaller suites. Use the same budgets for targeted commands so a large test file still fits. Preserve command output and exit status, return nonzero on interruption or cleanup failure, and report a timeout with the label, deadline and status 124. Measure existing runs before finalizing the defaults and record any adjustment in COMPLETION.md.
- On a Node test timeout, include the active test-file paths associated with the owned run at the deadline, even if the runner buffered their output. Use known test paths or explicit start markers to identify them without dumping process arguments or environment. Multiple active files are candidates, and the message must say so. If startup stalled before a file became active, say that. In the browser check, retain the reporter output and report the active project or spec when known. Check Node diagnostics with two fixture files, one of which exits normally while the other stalls.
- Track a command's isolated process group for its full lifetime, including cleanup when the leader exits first. The supervisor must survive unexpected death of its caller long enough to see ownership end and clean up. Handle TERM, INT and HUP, natural exit and startup failure. Use one watchdog per normal suite launch. For full runs, route each suite through the shared launcher with the full-run shell as the owner, including when a logging subshell starts the browser job. Machine and browser entry points reuse the same payload and watchdog configuration as the full runner. A full-run launch must not start a second suite watchdog inside the wrapper. The test-support suite intentionally starts watchdogs as fixtures. Treat those as owned nested work. Register each fixture watchdog and its group ownership under the outer run before it can launch detached work, and keep the registry stable when the test file dies. On cancellation the outer watchdog requests and awaits fixture cleanup up to the same bounded policy, force-cleans remaining verified groups if their watchdog dies or times out, and retains the lock until cleanup finishes. Exercise holder SIGKILL while the test-support suite has a live fixture watchdog and detached payload, and hold fixture cleanup beyond the browser watchdog releasing its lock share, assert the waiter is still blocked, then release the fixture and assert the waiter starts after both owned processes exit. Run the machine Gemini hooks snapshot and comparison as bounded setup and finalization owned by this launch. Execute the comparison after the test command has been stopped on deadline, and before publishing the suite result. Exercise this order through the full runner. Own groups explicitly. Never guess a signal target from its command line, signal the caller's group, scan for same-name Node processes, or depend on another later run to clean up. Ordinary descendants inherit the group. Give the watchdog a run-scoped registry of explicitly detached fixture groups. Register before detached work can escape, use verified group ownership that survives launcher exit, and have the watchdog read and clean those groups on the same shutdown path even when the test cannot run exit handlers. Use S2 for fixture integration. Ensure Playwright cancellation and its detached browsers are covered.
- Keep full-run lock serialization, the dirty-tree refusal, concurrent browser and sequential suite execution, logs, and the ordered commit summary. A suite timeout is a failed suite and the others can finish. An interrupted full run leaves no successful summary. With flock, the shell and active suite watchdogs keep the lock through cleanup, including when the shell itself is killed. Pass the lock to the watchdogs before suite work starts and keep it out of suite commands and their descendants so a leak cannot keep it forever. Preserve targeted machine wrapper's Gemini hooks guard, including its pre/post check when the test command times out or fails. The picker must still select the same tests and expand unquoted globs on Node 20 and 26.
- Add `test-support/test/supervised-run.test.js` with isolated short-lived fixtures for successful command with lingering child, nonzero command, timeout, TERM/INT/HUP including a TERM-resistant grandchild, caller SIGKILL, and overlapping runs. Assert bounded exit, diagnostics/status, and disappearance of owned live processes while the other run survives. Adapt `full-run.test.js` and `pick-tests.test.js` for the integration and status contracts. Update the holder SIGKILL fixture to verify both active suites and their owned children are gone before the queued run starts. Keep a live detached child in a wrapped suite during this check, and let the runner perform cleanup before the waiter starts. Add `node test-support/check-browser-cleanup.js` as a bounded browser cancellation check. Start the supervised npm/browser entry point and wait for live Chromium and Firefox group leaders owned by that run. Exercise interruption both during ordinary shutdown and after SIGKILL of the browser launchers so Playwright's cleanup cannot run. In the forced case pause only the two registered browser groups before killing their launchers so closed pipes cannot make the browsers exit first. Confirm the launchers are gone and both groups remain alive when watchdog cleanup starts. Assert both groups are gone when the runner returns. A bounded independent fixture cleanup must kill or resume paused processes if the check fails. Identify launchers and groups from the isolated run's registration, and retain an independent fixture cleanup if the check fails. Run this check and record its observations in COMPLETION.md. In the macOS CI portable suite step, run `node --test test-support/test/{supervised-run,run-dir}.test.js` to cover platform differences.
- A supervised run launched in a verifier pane must start cleaning up on pane interruption or caller loss and finish within the same bounded shutdown window, even if the verifier's disposable checkout disappears. It must not wait for the suite deadline once its pane-side caller has gone away. Add `test-support/test/verifier-pane-cleanup.test.js` to start a supervised fixture with a live detached child in an isolated tmux verifier pane, stop the session through the existing machine stop path, and assert the child exits within that window. Use a controlled TERM-resistant child and hold the watchdog in its bounded shutdown grace while Stop removes the checkout. Assert the checkout is absent while the detached child is still live, then let cleanup finish and assert the child is gone. Preserve unrelated processes. Keep the watchdog independent of the pane's controlling terminal and avoid relying on paths inside the deleted checkout after launch. Commands launched outside the supervised runners belong to the follow-up. Validate with the commands below.

```bash
node test-support/supervised-run.js --timeout-ms 600000 --label runner-tests -- node --test test-support/test/{supervised-run,full-run,pick-tests,node-concurrency,verifier-pane-cleanup}.test.js
bash machine/test/run.sh machine/test/switch-http.test.js
npm --prefix viewer test -- test/app-new-stub.test.js
```

### S2. Fix test teardown and investigate each reported hang

- Replace the two `while (!release) await ... setImmediate` loops in `machine/test/service.test.js` with bounded synchronization at the point where the mocked operation says it is ready. Observe rejection from the operation immediately, fail with the operation name if it never arrives, and release or abort it on every path. Exercise the failure path so a rejected or missing callback produces a diagnostic instead of spinning.
- Audit and run `service.test.js`, `switch-http.test.js`, `app-hub.test.js`, `app-new-stub.test.js`, `app-command-card.test.js`, `app-harnesses.test.js`, and `app-project-tools-card.test.js` individually and with normal contention. Use bounded repros with isolated fixture state. Fix confirmed cleanup defects, even when the historical failure cannot be reproduced. Record evidence per report in COMPLETION.md, distinguishing the cause demonstrated by the repro from a candidate explanation for the old process. Idle sockets alone do not establish causation. Start HTTP teardown by stopping new connections, then dispose of remaining sockets or explicitly tracked upgraded connections as applicable, and close initialized hubs, timers and shims in failure paths too. Use `t.after` or `finally` where ownership begins. Add a regression that holds an active request during fixture close and confirms bounded exit.
- In `viewer/test/helpers/server.js`, preserve isolated ports/cache roots and port-clash retries. Bound startup and test-helper HTTP operations including response body reads. Handle spawn error, failed readiness, and partial startup without leaving the child, streams, or timers. After successful readiness continue draining output without retaining it forever. Give stop bounded TERM/KILL and await actual exit. Prefer fixing test helpers and fixtures over changing the live viewer's shutdown contract.
- Fix the two observed orphan paths in `viewer/test/wc-tool.test.js` and `machine/test/tool-machine-run.test.js`. Audit the other detached groups created by supervised suites, including production code called inside fixture state such as `machine/lib/commands.js` and direct fixtures such as `machine/test/commands.test.js`. Integrate those groups with the same run-scoped registration. Prefer a shared test-only launch boundary and keep ordinary production process behavior. Record the launch paths covered and any paths with independent ownership in COMPLETION.md. Reuse `test-support/run-dir.js` process ownership where appropriate. For explicitly detached fixture groups, keep ownership until their descendants exit, even after the launcher exits. Give these test-owned groups bounded cleanup on success, errors and cancellation, with stale recovery using validated ownership on each OS. Avoid treating an existing PID alone as proof of ownership. Keep temp dirs isolated and preserve the fixture behavior under test. In `run-dir.test.js`, create an actual stale owner record for a registered detached group whose original leader has been reaped while a descendant is still live, and start an unrelated live process. Verify recovery uses a surviving, independently validated ownership record. Check the owned group is gone, the unrelated process survives, and the directory is removed. Add a second stale record pointing to the unrelated group ID with an invalid saved identity and verify the group still survives. Assert liveness portably on Linux and macOS, including when a stopped child is a zombie. Add a regression where an intermediate process exits, the owned grandchild stays alive, and the watchdog cleans it after forced cancellation that prevents the test process from running its own cleanup.
- Validate with the following commands. Also run each reported file in isolation through the same machine or viewer entry point with only that file as the argument.

```bash
bash machine/test/run.sh machine/test/{service,switch-http,tool-machine-run}.test.js
npm --prefix viewer test -- test/{app-hub,app-new-stub,app-command-card,app-harnesses,app-project-tools-card,wc-tool,server}.test.js
node test-support/supervised-run.js --timeout-ms 600000 --label run-dir -- node --test test-support/test/run-dir.test.js
bash machine/test/run.sh machine/test/commands.test.js
npm --prefix viewer run test:browser -- browser.spec.js
node test-support/check-browser-cleanup.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|
| Killing both the watchdog and everything that owns its cleanup with SIGKILL can prevent user-space cleanup. | Cover caller SIGKILL with an independent watchdog and keep deadlines and isolated process ownership as separate protections. | planning |
| A JavaScript test shim exposes different process identity backends to the watchdog and its descendants. | Native Linux and macOS share one backend across the run. The mixed-probe configuration requires injecting a different process table into different fixture processes. Uniform proc and forced-ps rechecks passed. | verification-5 |
| A local executable appears between the native-error preflight and the native spawn. | The probe forces a subsecond executable replacement. Normal fixture executables are stable during launch. The existing fallback still registers a returned live child for verified cleanup. | verification-6 |

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

### Round 1 — 2026-12-06

**Lanes:** intent gemini / gemini-4-neon, mechanics gpt / gpt-6.2-sol, cross-family yes.

**Changed since previous round:** First round, whole Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | blocking | npm explicit file is appended after the default glob. | upheld | S1 requires default files only with no explicit files and tests the wrapper invocation. |
| Mechanics | blocking | A watchdog can miss a detached group when test cleanup cannot run. | upheld | S1 requires watchdog-owned registration and S2 tests forced cancellation after launcher exit. |
| Mechanics | major | A killed full-run shell releases the lock before cleanup. | upheld | S1 keeps the lock in active watchdogs and checks the queued run starts after cleanup. |
| Mechanics | major | DELETE fails before a pending verifier appears in managed sessions. | upheld | S3 handles pending launches and checks cancellation via DELETE. |
| Mechanics | major | Service restart during launch can lose the verifier owner. | upheld | S3 requires recoverable ownership before pane work and checks restart recovery. |
| Mechanics | major | A passing Playwright run cannot show browser cleanup on cancellation. | upheld | S1 checks interruption with live Chromium and Firefox processes. |
| Mechanics | minor | Linux fallback tests miss macOS behavior. | upheld | S1 puts ownership and verifier tests in macOS CI. |
| Intent | major | Suite-level timeout messages do not identify the test that stalled. | upheld | S1 requires active test-file diagnostics and checks one completed file alongside one stalled file. |

### Round 2 — 2026-12-06

**Lanes:** intent gemini / gemini-4-neon, mechanics gpt / gpt-6.2-sol, cross-family yes.

**Changed since Round 1:** Specify supervised viewer file selection and file-level timeout diagnostics, detached group registration and lock retention, Playwright cancellation and macOS checks, and verifier launch cancellation and restart recovery.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Equal nested deadlines can suppress the machine timeout report and guard. | upheld | Entry points own their deadline and the outer backstop leaves time for bounded wrapper checks and cleanup. |
| Mechanics | major | Playwright's own shutdown can mask absent watchdog ownership. | upheld | Kill browser launchers after both browsers start and check both owned groups are removed. |
| Mechanics | major | Other test groups can detach beyond the two mapped fixture paths. | upheld | Audit and register detached groups across supervised suites, including command-card paths. |
| Mechanics | major | Early DELETE can wait on an untimed Git fetch. | upheld | Abort worktree preparation, bound DELETE, and exercise a stalled fetch. |
| Mechanics | major | Retried POST can relaunch a cancelled verifier. | upheld | Persist cancellation by attempt and check replay even after restart. |

### Round 3 — 2026-12-06

**Lanes:** intent gemini / gemini-4-neon, mechanics gpt / gpt-6.2-sol, cross-family yes.

**Changed since Round 2:** Define nested deadlines and machine post-check ordering, make browser cancellation independent of launcher cleanup, cover additional detached fixture groups, and bound early verifier cancellation and replay.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Hub Stop waits for the thread lock held by a pending verifier start. | upheld | S3 requires Stop to reach the same attempt during start I/O and tests the normal hub path. |
| Mechanics | major | A cancelled hub attempt can get a new verifier on retry. | upheld | S3 requires the hub and machine to retain the cancelled outcome and tests both replay and a fresh attempt. |
| Mechanics | major | A service restart during fetch can strand subprocesses before pane ownership exists. | upheld | S3 requires recoverable ownership from the first preparation process and tests restart with a live fetch child. |
| Mechanics | major | A cancelled queued verifier can remain pending behind an unrelated Git job. | upheld | S3 settles queued cancellation independently and checks that the preceding job survives. |

### Round 4 — 2026-12-06

**Lanes:** intent gemini / gemini-4-neon, mechanics gpt / gpt-6.2-sol, cross-family yes.

**Changed since Round 3:** Collin split out verifier session lifecycle changes. Verify the remaining test and runner scope and check for references that depended on S3. Earlier S3 decisions and review resolutions are history. Verifier session changes and their macOS verifier-specific check now belong to “Stop orphaned verifier commands.”

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | An outer watchdog can release the full-run lock before a nested watchdog finishes. | upheld | Use a single watchdog per suite. Check lock retention with a detached child during holder SIGKILL. |
| Mechanics | major | Direct signal tests miss verifier Stop and checkout removal. | upheld | Exercise existing Stop with a live supervised test child and confirm bounded exit after checkout removal. |
| Mechanics | minor | macOS tests can miss recovery of a stale registered group. | upheld | Add a portable stale-owner check that also proves an unrelated process survives. |
| Mechanics | minor | Historical S3 entries read as current scope. | upheld | Round 4 now points those entries to the follow-up. |

### Round 5 — 2026-12-06

**Lanes:** intent gemini / gemini-4-neon, mechanics gpt / gpt-6.2-sol, cross-family yes.

**Changed since Round 4:** Use one watchdog per suite, preserve the full-run lock through detached cleanup, and exercise verifier pane stop and portable stale-group recovery.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Killing standalone npm can leave the script shell and test alive. | upheld | Own the npm invocation and exercise killing only npm for both viewer scripts. |
| Mechanics | major | Test-support fixture watchdogs can outlive their suite and the full-run lock. | upheld | Register fixture watchdog ownership with the outer suite and check lock retention during their cleanup. |
| Mechanics | major | Checking checkout removal only after Stop misses the race. | upheld | Require live child and missing checkout at the same time, then observe bounded cleanup. |
| Mechanics | minor | Stale recovery can still skip a group when its leader has exited. | upheld | Exercise an already reaped leader and a live owned descendant in the portable sweep test. |

### Round 6 — 2026-12-06

**Lanes:** intent gemini / gemini-4-neon, mechanics gpt / gpt-6.2-sol, cross-family yes.

**Changed since Round 5:** Pin npm cancellation ownership and the shutdown barrier for intentionally nested fixture watchdogs. Require direct evidence of checkout deletion during cleanup and stale recovery after leader exit.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | The browser lock share can mask a broken fixture cleanup barrier in the regression. | downgraded | Minor test precision. S1 already requires the suite watchdog to retain its share until fixture cleanup finishes. The test now waits for the browser to release its share before checking the waiter. |
| Mechanics | minor | An unrelated process outside a stale record's target cannot show identity validation. | upheld | Add a stale entry naming the unrelated live group with an invalid identity and assert it survives. |
| Mechanics | minor | Killing Playwright's launcher can close pipes and stop the browser before observation. | upheld | Pause both registered groups until their launchers are gone and require watchdog cleanup to stop them. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Build supervisor and durable fixture ownership (tricky) | Supervisor core, run-dir, their tests | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker | Supervisor and run-dir raw and supervised tests | done |
| T2 | Supervise suite entry points and preserve full-run lock (tricky) | Suite wrappers, picker, runner tests, macOS CI, verification docs | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-2 | Full-run, picker, concurrency, standalone machine and viewer | done |
| T3 | Bound fixture synchronization and HTTP teardown (tricky) | Service and HTTP fixture tests, viewer server helper | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-3 | Reported machine and viewer files singly and in groups | done |
| T4 | Verify pane and browser cancellation and detached fixture paths (tricky) | Pane and browser regressions, tool fixtures and audit | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-4 | Pane, browser cleanup, tool and command regressions | done |
| R1-portable | Verify ownership through launcher exit and preserve interruption status (tricky) | Supervisor ownership and supervisor/run-dir tests | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-5 | Raw and supervised ownership tests plus backend probes | done |
| R1-hub | Close restarted hub and diagnose standalone fixture failures (tricky) | app-hub fixture and helpers | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-6 | Standalone app-hub and grouped viewer commands | done |
| R2-anchor | Hold verified ownership through TERM and KILL (tricky) | Group anchor, supervisor cleanup and regressions | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-7 | Linux and forced-ps late-child probes plus supervisor and browser gates | done |
| R3-entry | Preserve fork registration and short isolated pane paths (tricky) | Fork preload, portable pane fixture and verification pointers | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-8 | Filtered fork, deep TMPDIR and runner checks | done |
| R4-fork | Handle native fork overloads and preload ordering (tricky) | Detached fork preload and supervisor tests | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-9 | Filtered fork forms, proc and forced-ps backend and runner tests | done |
| R4-fixtures | Keep verifier bus and timeout fixtures isolated (tricky) | Verifier pane and affected machine/browser tests | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-10 | Deep TMPDIR pane, service and browser checks | done |
| R5-read | Bound the intentional large project scan (tricky) | Project lead read fixture | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-11 | Focused and full project-lead test file | done |
| R5-spawn | Preserve native startup errors and bound Try fixture (tricky) | Detached spawn preload and Try test | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-13 | Native startup and Try fixtures, ownership and five-file verifier gate | done |
| R5-budget | Reconcile machine deadline with measured full workload | Runner, picker and portable group capture | gpt-6.2-sol integration | — | Ownership and entry-point tests | done |

| R6-spawn | Preserve remaining native startup diagnostics and argv0 (tricky) | Test launch preload and ownership fixtures | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-14 | Isolated native control and supervised fixture checks | done |
| R7-http | Stop accepting before fixture start drain (tricky) | Service and switch HTTP fixture close | Standard, gemini-4-hydrogen | wc-5bf2e9f67161-worker-15 | Held-start regression and both reported files | done |

## Log

- Mapper recorded actual process trees and candidate causes. Its bounded runs did not reproduce the historical hang.
- Build readiness: the app and machine answered, the lead is ready, and Codex preflight passed. Full verification is selected.
- 2026-12-06 — T1 accepted (band: self): supervisor/run-dir raw and supervised checks both passed 34/34 at c3f35e679. Reviewed cleanup and verified identity, setup cancellation, nested registry, and timeout diagnostics.
- 2026-12-06 — Choice: T1, watchdog: 2 s TERM grace, a 2 s post-KILL wait, and a 30 s bound for each hooks script. Keep live registration in a per-suite registry and transmit active reporter markers through it.
- 2026-12-06 — Choice: T1, process identity: a same-PID exec gate records group ownership before releasing detached payloads. Surviving member identities or a verified launch marker support reaped-leader cleanup. The watchdog exposes its suite label to distinguish the existing full-run payload from an intentionally nested fixture.
- 2026-12-06 — T3 accepted (band: self): repeated combined machine and viewer commands with isolated state, 178 and 313 passed. The supervised repeats are part of final integration.
- 2026-12-06 — Choice: T3, fixture teardown: share the HTTP fixture helper and use two seconds for close inspection, 15 seconds for response reads and five seconds for service mock synchronization. Track child settlement at spawn and bound the viewer server TERM and KILL waits separately.
- 2026-12-06 — T2 accepted (band: self): reran entry-point, lock and picker checks through outer supervision, 41/41 passed. Targeted switch HTTP passed through the public machine wrapper.
- 2026-12-06 — Choice: T2, deadline: 60 minutes for browser runs, with the standalone two-worker policy and measured full-run baselines of 1,024 to 1,493 seconds. Retain 15 minutes for viewer Node and machine and 10 minutes for smaller suites.
- 2026-12-06 — Choice: T2, invocation: expand the default viewer Node files in the wrapper, skip a redundant supervisor only for a matching outer suite, preserve helper-suite status through one shell command, and report active browser specs through a second reporter alongside the list.
- 2026-12-06 — T4 accepted (band: self): repeated the verifier pane Stop, both real browser cancellation modes, and the standalone tool and command checks. All passed.
- 2026-12-06 — Choice: T4, fixture isolation: use an explicit tmux socket, systemd shims and a held detached child to verify Stop removes the checkout during the cleanup grace. The browser probe uses verified registrations and its own bounded cleanup.
- 2026-12-06 — Integration: brought in origin/main at 43ff7dd6a before independent verification. The automatic merge preserved the scoped test changes.
- 2026-12-06 — Verification 1 checked 87df75ee1 against 43ff7dd6a. The nine Spec commands passed. Six gaps went to remediation, including a reproduced ps-backend ownership failure.
- 2026-12-06 — R1-portable accepted (band: self): 41 raw and 41 supervised ownership tests passed, and the forced ps probe and both browser cleanup modes passed.
- 2026-12-06 — Choice: R1-portable, group ownership: a bounded sleep process anchors the group before each guarded exec is released. Snapshot verified members before TERM, and remove an anchor promptly when its launcher exits and it is the last member.
- 2026-12-06 — Choice: integration, timeout reporting: distinguish a stall after all known test files exit from a startup stall. The targeted fixture printed the revised diagnostic with status 124.
- 2026-12-06 — R1-hub accepted (band: self): three focused app-hub checks and 55 viewer server and port-retry checks passed. The initial grouped acceptance exposed an isolated port collision in the atomic-write fault fixture. The worker switched it to the shared startup helper and its five-attempt retry handling.
- 2026-12-06 — Choice: R1-hub, thread fixture: add exact creation status to diagnostics in the two affected cases. Preserve the shared fixture's existing callers and keep restart Hub teardown in finally.
- 2026-12-06 — Verification 2 checked f4b47124a. All nine Spec commands and all named files passed. One gap remained in ownership of a child spawned during TERM shutdown.
- 2026-12-06 — R2-anchor accepted (band: self): baseline escaped in four isolated probes. All four stopped with status 143 after the fix, including suite and detached fixture groups on the proc and forced-ps backends. The 74 runner checks, 14 run-dir checks and both browser cancellation modes passed.
- 2026-12-06 — Choice: R2-anchor, cleanup: publish anchor readiness after installing the TERM disposition, then retain that identity until verified final KILL. An anchor-only group can go straight to final cleanup without consuming the full grace period.
- 2026-12-06 — Verification 3 checked d523e8c1b and confirmed all Round 1 and Round 2 repairs. Three distinct fork, socket path and verification pointer gaps went to remediation.
- 2026-12-06 — R3-entry accepted (band: self): the filtered fork passed on proc and forced ps. The 49-test supervised runner subset passed again with a deliberately deep private TMPDIR. Verified all three viewer fixture line pointers against source.
- 2026-12-06 — Choice: R3-entry, fork and socket: preserve the necessary test-only NODE_OPTIONS and explicit preload argument in a filtered fork, and move only the isolated socket into a short private run-dir base.
- 2026-12-06 — Verification 4 checked e135fcae7. Explicit-argument filtered forks, the private socket path, and all verification pointers passed. The verifier found remaining native fork forms, tmux bus isolation and two validation failures under load.
- 2026-12-06 — R4-fork accepted (band: self): repeated all 51 supervised ownership tests. Direct npm probes confirmed registrations and stopped descendants for the native fork variants on proc and forced ps.
- 2026-12-06 — Choice: R4-fork, argument normalization: use the same detached overload selection for fork and spawn, preserve native execArgv processing, prepend the guard before caller preloads, and leave the watchdog's ordering compatible with outer test shims.
- 2026-12-06 — R4-fixtures accepted (band: self): repeated the deep-TMPDIR pane probe under a connect-only trace without a host bus connection, the idle-usage timeout regression and five Firefox repeats. The worker also passed standalone service, grouped machine and full browser.spec checks.
- 2026-12-06 — Choice: R4-fixtures, test teardown: point tmux at unreachable fixture paths for both D-Bus addresses, use a 1.5 s usage fixture deadline with atomic readiness, and unroute the verdict fixture before closing its server.
- 2026-12-06 — Verification 5 passed all Spec validation and reported standalone files on 9f13947f4, and the browser and pane probes. Accepted one rare path involving conflicting injected process identity backends.
- 2026-12-06 — Full run on 9f13947f4 found a viewer large-read timeout, machine spawn-error regressions, a Try fixture timeout classification failure, and the machine suite deadline. The browser arrow timed out at its known comparison-commit case.
- 2026-12-06 — R5-read accepted (band: self): the worker passed all 101 project-lead tests. The starter independently passed the isolated large project-read case in 45.4 seconds.
- 2026-12-06 — Choice: R5-read, fixture budget: give this 25,000-row request 120 seconds and observe its early rejection and final cancellation. Keep the short shared deadline and the responsiveness assertion.
- 2026-12-06 — R5-budget accepted: 79 supervised runner tests and 14 supervised run-dir tests passed after the deadline and anchored registration changes.
- 2026-12-06 — Choice: R5-budget, measured deadline: raise only the machine suite to 20 minutes after the first full run exhausted the original 15 while Try was active. Use the verified anchor as the initial member record so guarded startup skips the process-table scan.
- 2026-12-06 — R5-spawn first worker passed the original six full-run failures and 108 test-support checks. The five-file gate found a separate 200 ms optional-ancestry fixture failure twice. The worker also left the cwd-relative and empty PATH classifications unsafe. Dispatched a new worker to finish both issues before acceptance.
- 2026-12-06 — R5-spawn accepted (band: self): the starter repeated 39 supervisor tests, four Try cases and the four other affected machine files at d76e85e86. The four files had 108 passes and one host-dependent skip.
- 2026-12-06 — Choice: R5-spawn, preflight: leave uncertain environment, credential and filesystem checks gated. Preserve native startup errors for unambiguous missing and non-executable targets. Register any verified child returned by the fallback. Probe child-relative paths without lexical normalization and test the exact PID's registry entry before payload.
- 2026-12-06 — Choice: R5-spawn, Try fixtures: stub required Git responses with real fixture commit IDs for the sub-500 ms Status decision. Use 2 s and 1.2 s metadata limits for the two slow-path tests and 3 s injected stalls.
- 2026-12-06 — Verification 6 checked 5166e9bb5. The prior full-run machine and viewer retry files passed. Eight Spec commands exited 0. The ninth reproduced the baseline browser arrow timeout. Two new native launch gaps went to remediation. A deliberately raced executable replacement was accepted under the realism rule.
- 2026-12-06 — R6-spawn accepted (band: self): the starter repeated all 41 supervised ownership tests and four focused machine Try checks at ccd7986a9.
- 2026-12-06 — Choice: R6-spawn, executable probe: inspect at most 256 bytes of a regular file using a nonblocking open, cap interpreter lookup at three levels, and keep unreadable and ambiguous inputs gated.
- 2026-12-06 — Choice: R6-spawn, argv0: use a post-release Bash exec -a for an explicit string and suppress Bash startup hooks while applying it. The default shell path continues to exec directly.
- 2026-12-06 — Verification 7 checked e6bdd981c. All nine Spec commands, all seven reported files and the three retained retries passed. The native launch comparisons passed. A new isolated probe reproduced an existing S2 fixture close-order defect on both the checked and comparison commits.
- 2026-12-06 — R7-http accepted (band: self): the starter repeated 190 supervised service and switch HTTP tests at 8884ec83e, including both isolated held-start regressions.
- 2026-12-06 — Choice: R7-http, fixture coverage: test both close helpers in place. Reuse the existing mock gate in service and use a local bounded gate in switch HTTP. Convert the context-restart fixture's last raw HTTP close to the bounded helper.
- 2026-12-06 — Verification 8 passed `13eb03c4d0ff620104aad932ee741ba1818495ae` on hearth. All nine Spec commands and retained retries passed, including the ordinary Stop and both browser cleanup modes. The full run on the same exact commit exited 0 for all nine suites. COMPLETION.md contains its ordered summary.
