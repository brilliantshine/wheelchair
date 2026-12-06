---
slug: orphaned-test-processes
status: ready-for-review
created: 2026-12-06
---

# Stop orphaned test processes

**Idea:** `IDEA.md`. Current paths and hearth evidence are in `MAP.md`.

## Open Questions

### Q1. Should verifier session cancellation move to a follow-up?

The test fixes and supervised runners can ship together. Verifier cancellation also covers commands outside those runners and changes the app's session-start and stop paths. Collin can keep that work here or move it to a separate thread.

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

## Spec

### S1. Bound normal test runs and shut down their process trees

- Add a shared test command supervisor at `test-support/supervised-run.js`. Use `node test-support/supervised-run.js --timeout-ms <ms> --label <label> -- <command> [args...]` for direct invocation. Use it from `full-run.sh` for each suite, `machine/test/run.sh` for both full and targeted runs, viewer's Node and Playwright npm scripts, and the test picker's Node commands. Update documented verification commands and matching code pointers so the normal standalone and targeted entry points are supervised. Keep Node's file isolation, shell glob expansion, filter arguments, concurrency, and exit status. The viewer Node wrapper supplies the default glob only if there are no explicit file arguments. Verify that passing one file runs only that file and replace the hard-coded script assertion in `node-concurrency.test.js` with coverage of the wrapper's actual invocation. Use stock Node and Bash on macOS and Linux. An intentional raw `node --test` outside these entry points bypasses runner supervision.
- Give the supervisor an explicit positive wall-clock deadline, a suite or file label for diagnostics, and a short bounded TERM grace followed by KILL. Start with 20 minutes for Playwright, 15 minutes for each viewer Node or machine suite, and 10 minutes for smaller suites. Use the same budgets for targeted commands so a large test file still fits. Preserve command output and exit status, return nonzero on interruption or cleanup failure, and report a timeout with the label, deadline and status 124. Measure existing runs before finalizing the defaults and record any adjustment in COMPLETION.md.
- On a Node test timeout, include the active test-file paths associated with the owned run at the deadline, even if the runner buffered their output. Use known test paths or explicit start markers to identify them without dumping process arguments or environment. Multiple active files are candidates, and the message must say so. If startup stalled before a file became active, say that. In the browser check, retain the reporter output and report the active project or spec when known. Check Node diagnostics with two fixture files, one of which exits normally while the other stalls.
- Track a command's isolated process group for its full lifetime, including cleanup when the leader exits first. The supervisor must survive unexpected death of its caller long enough to see ownership end and clean up. Handle TERM, INT and HUP, natural exit and startup failure. A supervised entry point owns its suite deadline and reports its timeout. The full-run watchdog for that wrapper is an owner-loss and interruption backstop. Set its deadline later than the entry point deadline by at least the explicit bounds for wrapper setup, the inner watchdog's cleanup, and wrapper post-check. The outer watchdog owns the suite deadline only for commands without a supervised entry point. Exercise machine timeout through the full runner and assert that file diagnostics and the hooks post-check finish before the suite status is recorded. Own groups explicitly. Never guess a signal target from its command line, signal the caller's group, scan for same-name Node processes, or depend on another later run to clean up. Ordinary descendants inherit the group. Give the watchdog a run-scoped registry of explicitly detached fixture groups. Register before detached work can escape, use verified group ownership that survives launcher exit, and have the watchdog read and clean those groups on the same shutdown path even when the test cannot run exit handlers. Use S2 for fixture integration. Ensure Playwright cancellation and its detached browsers are covered.
- Keep full-run lock serialization, the dirty-tree refusal, concurrent browser and sequential suite execution, logs, and the ordered commit summary. A suite timeout is a failed suite and the others can finish. An interrupted full run leaves no successful summary. With flock, the shell and active suite watchdogs keep the lock through cleanup, including when the shell itself is killed. Pass the lock to the watchdogs before suite work starts and keep it out of suite commands and their descendants so a leak cannot keep it forever. Preserve targeted machine wrapper's Gemini hooks guard, including its pre/post check when the test command times out or fails. The picker must still select the same tests and expand unquoted globs on Node 20 and 26.
- Add `test-support/test/supervised-run.test.js` with isolated short-lived fixtures for successful command with lingering child, nonzero command, timeout, TERM/INT/HUP including a TERM-resistant grandchild, caller SIGKILL, and overlapping runs. Assert bounded exit, diagnostics/status, and disappearance of owned live processes while the other run survives. Adapt `full-run.test.js` and `pick-tests.test.js` for the integration and status contracts. Update the holder SIGKILL fixture to verify both active suites and their owned children are gone before the queued run starts, without the fixture doing the runner's cleanup. Add `node test-support/check-browser-cleanup.js` as a bounded browser cancellation check. Start the supervised npm/browser entry point and wait for live Chromium and Firefox group leaders owned by that run. Exercise interruption both during ordinary shutdown and after SIGKILL of the browser launchers so Playwright's cleanup cannot run. In the forced case confirm both browser groups are live when watchdog cleanup begins and both are gone when the runner returns. Identify launchers and groups from the isolated run's registration, and retain an independent fixture cleanup if the check fails. Run this check and record its observations in COMPLETION.md. In the macOS CI portable suite step, run `node --test test-support/test/{supervised-run,run-dir}.test.js` and `bash machine/test/run.sh machine/test/verifier-cleanup.test.js` to cover platform differences. Validate with the commands below.

```bash
node test-support/supervised-run.js --timeout-ms 600000 --label runner-tests -- node --test test-support/test/{supervised-run,full-run,pick-tests,node-concurrency}.test.js
bash machine/test/run.sh machine/test/switch-http.test.js
npm --prefix viewer test -- test/app-new-stub.test.js
```

### S2. Fix test teardown and investigate each reported hang

- Replace the two `while (!release) await ... setImmediate` loops in `machine/test/service.test.js` with bounded synchronization at the point where the mocked operation says it is ready. Observe rejection from the operation immediately, fail with the operation name if it never arrives, and release or abort it on every path. Exercise the failure path so a rejected or missing callback produces a diagnostic instead of spinning.
- Audit and run `service.test.js`, `switch-http.test.js`, `app-hub.test.js`, `app-new-stub.test.js`, `app-command-card.test.js`, `app-harnesses.test.js`, and `app-project-tools-card.test.js` individually and with normal contention. Use bounded repros with isolated fixture state. Fix confirmed cleanup defects, even when the historical failure cannot be reproduced. Record evidence per report in COMPLETION.md, distinguishing the cause demonstrated by the repro from a candidate explanation for the old process. Idle sockets alone do not establish causation. Start HTTP teardown by stopping new connections, then dispose of remaining sockets or explicitly tracked upgraded connections as applicable, and close initialized hubs, timers and shims in failure paths too. Use `t.after` or `finally` where ownership begins. Add a regression that holds an active request during fixture close and confirms bounded exit.
- In `viewer/test/helpers/server.js`, preserve isolated ports/cache roots and port-clash retries. Bound startup and test-helper HTTP operations including response body reads. Handle spawn error, failed readiness, and partial startup without leaving the child, streams, or timers. After successful readiness continue draining output without retaining it forever. Give stop bounded TERM/KILL and await actual exit. Prefer fixing test helpers and fixtures over changing the live viewer's shutdown contract.
- Fix the two observed orphan paths in `viewer/test/wc-tool.test.js` and `machine/test/tool-machine-run.test.js`. Audit the other detached groups created by supervised suites, including production code called inside fixture state such as `machine/lib/commands.js` and direct fixtures such as `machine/test/commands.test.js`. Integrate those groups with the same run-scoped registration. Prefer a shared test-only launch boundary and keep ordinary production process behavior. Record the launch paths covered and any paths with independent ownership in COMPLETION.md. Reuse `test-support/run-dir.js` process ownership where appropriate. For explicitly detached fixture groups, keep ownership until their descendants exit, even after the launcher exits. Give these test-owned groups bounded cleanup on success, errors and cancellation, with stale recovery using validated ownership on each OS. Avoid treating an existing PID alone as proof of ownership. Keep temp dirs isolated and preserve the fixture behavior under test. Add a regression where an intermediate process exits, the owned grandchild stays alive, and the watchdog cleans it after forced cancellation that prevents the test process from running its own cleanup.
- Validate with the following commands. Also run each reported file in isolation through the same machine or viewer entry point with only that file as the argument.

```bash
bash machine/test/run.sh machine/test/{service,switch-http,tool-machine-run}.test.js
npm --prefix viewer test -- test/{app-hub,app-new-stub,app-command-card,app-harnesses,app-project-tools-card,wc-tool,server}.test.js
node test-support/supervised-run.js --timeout-ms 600000 --label run-dir -- node --test test-support/test/run-dir.test.js
bash machine/test/run.sh machine/test/commands.test.js
npm --prefix viewer run test:browser -- browser.spec.js
node test-support/check-browser-cleanup.js
```

### S3. Close the verifier cancellation gap

- Tie verifier pane commands and descendants to a per-verifier owner, including ad-hoc scripts outside the suite wrappers. This belongs to the pane launch path, including respawn if verifiers can use it. The current `systemd-run` around the tmux client does not establish ownership of a pane created by an existing tmux server. On Linux with a user systemd manager, put the pane command itself inside its own identified scope or equivalent cgroup and stop only that owned scope; include descendants that create other process groups. Provide a bounded process-tree fallback for macOS and Linux without a user manager, using verified process identities and the verifier pane only. Keep the PTY, CLI environment, transcript continuity, tmux server, and neighboring sessions intact. Persist the attempt's ownership before preparation can launch any subprocess, including Git. Before permitting each preparation process or the pane to proceed, ensure that process belongs to an owner that survives service restart. Use a durable owner or a launch handshake that closes the gap between starting a process and recording it. Recover incomplete starts and clean owned fetch children on restart before discarding ownership records. Persist only what teardown needs. Old sessions without metadata must still stop safely.
- Use the same teardown for explicit stop, fatal stop and cancellation while starting. The authorized DELETE route must recognize the pending verifier launch before `managed(name)` would reject it. Record cancellation against that launch before returning. Abort any owned in-flight preparation, including Git fetch and its children, and prevent a queued continuation from starting a pane. Bound the stop request within the hub's request budget. If cleanup is still running, return pending through the existing 202 contract and make retries join that cleanup. Report stopped only when cleanup finishes. A replay of the same cancelled start attempt returns a cancelled outcome, including after service restart. Keep the cancellation record for that identity through the hub's retry lifetime, use no reusable secret as its persisted key, and allow a fresh attempt. A verifier whose preparation is queued behind an unrelated Git job cancels without waiting for that job. Remove its queued entry or settle it separately and make its continuation a no-op. Leave the preceding job running. At the hub, publish the pending launch identity before waiting on machine I/O and allow an authorized Stop to reach that attempt while the POST is in flight. Keep role, starter, and thread checks intact. Reconcile start and stop replies under the thread lock so a late start reply cannot revive a cancelled attempt. Preserve the cancelled result for the same starter and attempt in both the hub and machine, and allow a fresh attempt. On normal pane exit, clean its remaining owned children. Handle retries and a stale stop without touching a replacement, and keep verifier cleanup bounded before deleting its worktree. Reuse existing lifecycle plumbing and report cleanup failures through the existing stop error path. Keep the verifier's normal interactive lifetime and tool access. A per-command deadline for supervised tests is supplied by S1.
- Add `machine/test/verifier-cleanup.test.js` for verifier-owned Node descendants, natural exit, cancellation through DELETE while a fetch child is live, cancellation while queued behind another fetch that must survive, cancelled POST replay before and after restart, service restart while a fetch child is live, and concurrent verifier/unrelated process isolation. Add a hub integration case in `viewer/test/app-hub.test.js` that starts a verifier through the normal session request, stalls preparation, calls the normal Stop path, and confirms it reaches the machine before the start can return. Retrying the same starter and attempt must return cancelled, and a fresh attempt must start. Validate with `npm --prefix viewer test -- test/app-hub.test.js`. Exercise a TERM-resistant child and, on Linux with a working user manager, a different process group inside the verifier scope. Exercise fallback teardown without systemd on macOS CI as specified in S1. Check service regressions with `bash machine/test/run.sh machine/test/{verifier-cleanup,service,switch-http}.test.js`. Discovery of a legacy process must never trigger machine-wide cleanup.

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|
| A portable fallback cannot recover a deliberately detached process whose ancestors exit before it can be observed. | No systemd cgroup on macOS. Account for deliberately detached repository fixtures explicitly and test normal verifier descendants on the fallback. | planning |
| Killing both the watchdog and everything that owns its cleanup with SIGKILL can prevent user-space cleanup. | Cover caller SIGKILL with an independent watchdog and keep deadlines, isolation and scoped verifier shutdown as separate protections. | planning |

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

## Prior Work

| Spec item | State | Evidence | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- Mapper recorded actual process trees and candidate causes. Its bounded runs did not reproduce the historical hang.
