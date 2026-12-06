---
slug: orphaned-test-processes
status: ready-for-review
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

## Spec

### S1. Bound normal test runs and shut down their process trees

- Add a shared test command supervisor at `test-support/supervised-run.js`. Use `node test-support/supervised-run.js --timeout-ms <ms> --label <label> -- <command> [args...]` for direct invocation. Use it from `full-run.sh` for each suite, `machine/test/run.sh` for both full and targeted runs, viewer's Node and Playwright npm scripts, and the test picker's Node commands. Update documented verification commands and matching code pointers so the normal standalone and targeted entry points are supervised. Keep Node's file isolation, glob expansion, filter arguments, concurrency, and exit status. Use stock Node and Bash on macOS and Linux. An intentional raw `node --test` outside these entry points bypasses runner supervision.
- Give the supervisor an explicit positive wall-clock deadline, a suite or file label for diagnostics, and a short bounded TERM grace followed by KILL. Start with 20 minutes for Playwright, 15 minutes for each viewer Node or machine suite, and 10 minutes for smaller suites. Use the same budgets for targeted commands so a large test file still fits. Preserve command output and exit status, return nonzero on interruption or cleanup failure, and report a timeout with the label, deadline and status 124. Measure existing runs before finalizing the defaults and record any adjustment in COMPLETION.md.
- Track a command's isolated process group for its full lifetime, including cleanup when the leader exits first. The supervisor must survive unexpected death of its caller long enough to see ownership end and clean up. Handle TERM, INT and HUP, natural exit and startup failure. Nested supervisors in full runs must either share an owner or receive a bounded shutdown themselves. Own groups explicitly. Never guess a signal target from its command line, signal the caller's group, scan for same-name Node processes, or depend on another later run to clean up. Ordinary descendants inherit the group. Fixtures that intentionally start another group must register their ownership and cleanup as in S2. Ensure Playwright cancellation and its detached browsers are covered and confirm actual Chromium and Firefox children end.
- Keep full-run lock serialization, the dirty-tree refusal, concurrent browser and sequential suite execution, logs, and the ordered commit summary. A suite timeout is a failed suite and the others can finish. An interrupted full run leaves no successful summary and releases its lock after cleanup. Preserve targeted machine wrapper's Gemini hooks guard, including its pre/post check when the test command times out or fails. The picker must still select the same tests and expand unquoted globs on Node 20 and 26.
- Add `test-support/test/supervised-run.test.js` with isolated short-lived fixtures for successful command with lingering child, nonzero command, timeout, TERM/INT/HUP including a TERM-resistant grandchild, caller SIGKILL, and overlapping runs. Assert bounded exit, diagnostics/status, and disappearance of owned live processes while the other run survives. Adapt `full-run.test.js` and `pick-tests.test.js` for the integration and status contracts. Validate with the commands below.


```bash
node test-support/supervised-run.js --timeout-ms 600000 --label runner-tests -- node --test test-support/test/{supervised-run,full-run,pick-tests}.test.js
bash machine/test/run.sh machine/test/switch-http.test.js
npm --prefix viewer test -- test/app-new-stub.test.js
```

### S2. Fix test teardown and investigate each reported hang

- Replace the two `while (!release) await ... setImmediate` loops in `machine/test/service.test.js` with bounded synchronization at the point where the mocked operation says it is ready. Observe rejection from the operation immediately, fail with the operation name if it never arrives, and release or abort it on every path. Exercise the failure path so a rejected or missing callback produces a diagnostic instead of spinning.
- Audit and run `service.test.js`, `switch-http.test.js`, `app-hub.test.js`, `app-new-stub.test.js`, `app-command-card.test.js`, `app-harnesses.test.js`, and `app-project-tools-card.test.js` individually and with normal contention. Use bounded repros with isolated fixture state. Fix confirmed cleanup defects, even when the historical failure cannot be reproduced. Record evidence per report in COMPLETION.md, distinguishing the cause demonstrated by the repro from a candidate explanation for the old process. Idle sockets alone do not establish causation. Start HTTP teardown by stopping new connections, then dispose of remaining sockets or explicitly tracked upgraded connections as applicable, and close initialized hubs, timers and shims in failure paths too. Use `t.after` or `finally` where ownership begins. Add a regression that holds an active request during fixture close and confirms bounded exit.
- In `viewer/test/helpers/server.js`, preserve isolated ports/cache roots and port-clash retries. Bound startup and test-helper HTTP operations including response body reads. Handle spawn error, failed readiness, and partial startup without leaving the child, streams, or timers. After successful readiness continue draining output without retaining it forever. Give stop bounded TERM/KILL and await actual exit. Prefer fixing test helpers and fixtures over changing the live viewer's shutdown contract.
- Fix the two observed orphan paths in `viewer/test/wc-tool.test.js` and `machine/test/tool-machine-run.test.js`. Reuse `test-support/run-dir.js` process ownership where appropriate. For explicitly detached fixture groups, keep ownership until their descendants exit, even after the launcher exits. Give these test-owned groups bounded cleanup on success, errors and cancellation, with stale recovery using validated ownership on each OS. Avoid treating an existing PID alone as proof of ownership. Keep temp dirs isolated and preserve the fixture behavior under test. Add a regression where an intermediate process exits but the owned grandchild stays alive until cleanup.
- Validate with the following commands. Also run each reported file in isolation through the same machine or viewer entry point with only that file as the argument.

```bash
bash machine/test/run.sh machine/test/{service,switch-http,tool-machine-run}.test.js
npm --prefix viewer test -- test/{app-hub,app-new-stub,app-command-card,app-harnesses,app-project-tools-card,wc-tool,server}.test.js
node test-support/supervised-run.js --timeout-ms 600000 --label run-dir -- node --test test-support/test/run-dir.test.js
npm --prefix viewer run test:browser -- browser.spec.js
```

### S3. Close the verifier cancellation gap

- Tie verifier pane commands and descendants to a per-verifier owner, including ad-hoc scripts outside the suite wrappers. This belongs to the pane launch path, including respawn if verifiers can use it. The current `systemd-run` around the tmux client does not establish ownership of a pane created by an existing tmux server. On Linux with a user systemd manager, put the pane command itself inside its own identified scope or equivalent cgroup and stop only that owned scope; include descendants that create other process groups. Provide a bounded process-tree fallback for macOS and Linux without a user manager, using verified process identities and the verifier pane only. Keep the PTY, CLI environment, transcript continuity, tmux server, and neighboring sessions intact. Persist only ownership identifiers needed to stop or recover a live verifier safely after a service restart; old sessions without metadata must still stop safely.
- Use the same teardown for explicit stop, fatal stop and cancellation while starting. On normal pane exit, clean its remaining owned children. Handle retries and a stale stop without touching a replacement, and keep verifier cleanup bounded before deleting its worktree. Reuse existing lifecycle plumbing and report cleanup failures through the existing stop error path. Keep the verifier's normal interactive lifetime and tool access. A per-command deadline for supervised tests is supplied by S1.
- Add `machine/test/verifier-cleanup.test.js` for verifier-owned Node descendants, natural exit, cancellation, startup cancellation, and concurrent verifier/unrelated process isolation. Exercise a TERM-resistant child and, on Linux with a working user manager, a different process group inside the verifier scope. Exercise fallback teardown without systemd on macOS CI or a portable local fixture. Check service regressions with `bash machine/test/run.sh machine/test/{verifier-cleanup,service,switch-http}.test.js`. Discovery of a legacy process must never trigger machine-wide cleanup.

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

## Prior Work

| Spec item | State | Evidence | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- Mapper recorded actual process trees and candidate causes. Its bounded runs did not reproduce the historical hang.
