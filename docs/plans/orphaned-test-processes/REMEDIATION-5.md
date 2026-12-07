# Full run remediation

Checked and failed commit `9f13947f49712fbb3d28a5e507c76e4a4c30bc4a`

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

The exact retry files are `viewer/test/project-lead.test.js` and `machine/test/{folder-tools-run,harness-install,key-redact,screen,try}.test.js`. The machine timeout named `machine/test/try.test.js`. The browser arrow timeout is the same named case and timeout previously observed on the comparison commit by verifier 4. Its focused command is `npm --prefix viewer run test:browser -- browser.spec.js --project=chromium --grep 'no drawn arrow'`.

## Worker briefs

Plan orphaned-test-processes, remediation R5-read. Lead wc-5bf2e9f67161-lead, starter wc-5bf2e9f67161-sub-lead. Full run on exact commit 9f13947f49712fbb3d28a5e507c76e4a4c30bc4a recorded viewer-node exit 1 after 337 seconds. In viewer/test/project-lead.test.js:1198, 'HTTP list poll can finish while a large project read is scanning', intentionally scans 25,000 history entries. The new generic HTTP helper aborted the scan at 15000ms while the suite had browser contention (line 1210). The comparison helper had no timeout, so this error is branch-introduced. Ownership: viewer/test/project-lead.test.js, viewer/test/helpers/app.js only if necessary, and docs/plans/orphaned-test-processes/reports/R5-read.md. Give this intentionally large scan a longer explicit bounded request timeout with the existing api options. Keep bounded poll behavior and assertion it finishes before the scan. Observe scan rejection immediately and preserve teardown, using existing fixture logic. If the delay indicates a different actual failure, report with evidence. No production changes. Reproduce the failing path in a bounded isolated fixture if practical and re-run the named test plus the file through npm offline. Do not start full run, which is still completing its other suites on the main worktree. Test signals only to verified fixture-owned identities. No real services or old hearth processes. If the same gate fails twice, stop and report rather than iterating. List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

Plan orphaned-test-processes, remediation R5-spawn. Lead wc-5bf2e9f67161-lead, starter wc-5bf2e9f67161-sub-lead. Full run on 9f13947f49712fbb3d28a5e507c76e4a4c30bc4a exposed test preload regressions in machine/test/{folder-tools-run,harness-install,key-redact,screen,try}.test.js. The shell exec gate currently changes native asynchronous ENOENT into shell exit 127 and non-null PID for a missing command. Preserve ordinary spawn failure signals/status and argument behavior without releasing any startable detached payload before registration. One focused option: resolve whether the actual native executable or configured shell can be executed with the caller's PATH/cwd/env; when absent/non-executable return native origSpawn, which supplies the error and starts no payload, while present programs still use the same verified gate. Cover missing executable by absolute and PATH, existing ordinary command and missing custom shell. Handle invalid input and opts.env PATH or omitted PATH the way Node does. Use existing code where appropriate; avoid modifying production commands or weakening any assertions. The independent failure 'metadata timeout in folder check is reported as a timeout' in machine/test/try.test.js happens with metadataTimeout 100ms under full contention while a shim deliberately sleeps 2 seconds on ls-files. Reproduce or adjust this fixture using a realistic >1s startup allowance preserving the timeout intent and expected message; leave production policy unchanged. Own test-support/{detached-preload.js,process-ownership.js,supervised-watchdog.js} as necessary, test-support/test/supervised-run.test.js and machine/test/try.test.js, plus docs/plans/orphaned-test-processes/reports/R5-spawn.md. Failing log: /tmp/wc-1000/6c1db8dbfe5b/wc-orphaned-build.PIQeDu6U/full-9f13947/machine.log. All activity remains in isolated fixtures, none against existing hearth processes or services. Run all five named files supervised, plus supervised-run tests. Do not start a full run. If the same gate fails twice, stop and report rather than iterating. List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

## Integration checks

Use a 20-minute machine budget in standalone, full and picker commands after the observed 900-second timeout. Keep viewer Node at 15 minutes and smaller suites at 10. Preserve the bounded hooks guard and speed up gated registration where an anchor has already provided verified identity. Recheck the runner and ownership regressions before dispatching verification with the failed commit as picker base.


## Worker re-check

The first worker's partial commit `b7917c411` passed all six machine regressions targeted from the full run and 108 test-support checks. Its supervised five-file command failed twice at `machine/test/try.test.js:916` on a separate Status test that couples a 200 ms ancestry policy check to actual Git process startup. The second run took 786 seconds, with 220 passing, one failing and one skipped. Its first run also exposed one transient in the longer ignored-file scan fixture. The second worker will isolate the policy assertion from process startup, preserve the slow-scan regression and handle the remaining POSIX PATH cases before integration. The independent verifier repeats the whole five-file command.
