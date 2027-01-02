# Remediation 2 — Full repository run

The independent verifier passed at `4fbd37e49108129214be8ad37de414025979bea2`. The full repository run on that exact revision returned:

```text
commit 4fbd37e49108129214be8ad37de414025979bea2
suite viewer-browser exit 1 seconds 1244
suite viewer-node exit 1 seconds 689
suite machine exit 1 seconds 670
suite test-support exit 0 seconds 77
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 34
```

- `viewer/test/app-popup-loader.spec.js`, “the thread page loads every thread module once in order”, failed at line 61 with expected length 31 and received 30. The exact check passed at comparison commit `dd3d427cbc46686ad6ccddab3a0798de1ff63bb4`. The thread page omits the new Linear handoff module from its ordered module list. A scratch copy that registers the module before its first consumer passed all six focused browser checks.
- `viewer/test/app-mockup-split.spec.js`, “modified and middle comparison picture presses reach their picture pages”, exceeded 30 seconds at `browserContext.waitForEvent` on line 580. The same test and error reproduced at the comparison commit.
- `viewer/test/app-agy-succession.test.js` exited 1 with 46 passes and one failure. The cached runner log includes the tally and its last tests, with no name for the failed assertion. All 47 passed in direct feature and baseline reruns. A traced cache-run invocation of the exact feature test file also passed.
- `machine/test/service.test.js` exited 1 with 160 passes and 35 failures. The log tail records missing fixture worktree files in “a lead checkout is not reused while another session in its thread is starting” and “lead checkout reuse requires same-thread native owners to be confirmed stopped”. Untraced direct reruns reported timing failures, including “an unconfirmed first message never sends what someone typed while it was pending”, which expected `ready` and got `starting` at line 539 on both feature and comparison revisions. Traced isolated reruns passed all 195 fixtures on each revision. The full-run failures remain open and require a clean full rerun.

## R2-1 — Restore the ordered thread module list

The loader checks each thread module has one script tag in the intended order. The new Linear handoff file is already a dependency of the thread header. Register it once in `viewer/pages/thread.html` before `head-menu.js`, its first listed consumer. Own only the thread module declaration and your report. Keep the existing exact loader assertion and run its whole browser spec plus the Linear sender checks. Write the Cause note before editing and put it in the fix commit and report. Use only synthetic fixture data. Supply one result with the exact tested commit and report.

## Retry commands

```bash
npm --prefix viewer run test:browser -- test/app-popup-loader.spec.js
npm --prefix viewer run test:browser -- test/app-mockup-split.spec.js --project=chromium --grep 'modified and middle comparison picture presses'
npm --prefix viewer test -- test/app-agy-succession.test.js
bash machine/test/run.sh machine/test/service.test.js
```

Pin the verified remediation and use `4fbd37e49108129214be8ad37de414025979bea2` as the picker base. The recheck includes the actual failed files. After the independent pass, run the repository suite with the supported concurrency controls to reduce simultaneous contention.
