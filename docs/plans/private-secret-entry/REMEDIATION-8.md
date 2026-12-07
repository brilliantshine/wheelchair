# Verification remediation 8

Both verifiers passed commit `b17d93ad8b6b3cff7c897b9f5169f29bef7798cb`. The full run then exposed four branch gaps across eight failing tests. Two browser failures matched existing failures on the comparison commit.

## Full run evidence

```text
commit b17d93ad8b6b3cff7c897b9f5169f29bef7798cb
suite viewer-browser exit 1 seconds 1054
suite viewer-node exit 1 seconds 334
suite machine exit 1 seconds 303
suite test-support exit 0 seconds 59
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 24
suite install exit 0 seconds 66
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 37
```

## Findings

- GAP: `viewer/test/app-handoff-ops.test.js`, “faults at every operation step converge to the uninterrupted record” — `advance/claim-push`: separate fixtures now generate different valid `local_run_id` values and compare them literally.
- GAP: `viewer/test/app-hub.test.js`, “retract validates targets, removes pins and refuses stale presses” — expected an exact kind list that omitted the new retractable `private_secret` card.
- GAP: `machine/test/project-tools-state.test.js` — “state ownership, invalid files, failure, reset, retry and persistence”, “verifier checkout cannot reset; deleting thread file resets”, and “invalid saved state falls back and valid saved state loads” failed because the machine-owned bridge makes the project folder extras list nonempty. An unrelated tool session can clear real project warnings, and saved state no longer resets on a missing or invalid project config.
- GAP: `machine/test/multi-repo-workspace.test.js` and `machine/test/win-forward-service.test.js` — the generated Linux launch config now includes `wheelchair-private-tools`, as required. Three existing tests expect only the project entry or no MCP file. Keep testing the eligibility of project and Windows tools alongside the independent bridge.

The comparison commit `12aa1f274923d48f056c0355d2d228b7b1456302` passed the affected viewer and machine tests, including 20 handoff, one retraction, 27 machine workspace/state, and 12 Windows forwarding tests.

## Baseline browser failures

Both occurred in Chromium. The same test and same error were reproduced in an isolated checkout of the comparison commit:

- `test/background-network.spec.js:219`, “failed late save cannot affect a new section visit”, failed at the image identity assertion (expected `true`, received `false`), two of 10 repeats.
- `test/browser.spec.js:2158`, “no drawn arrow's line passes through either box it connects, over every committed graph”, exceeded the 30-second timeout, five of six concurrent repeats. One reproduced the same secondary `page.goto: Target page, context or browser has been closed` at line 2181.

## Work

| Gaps | Task | Objective |
|---|---|---|
| 1, 2 | T18 | Check fresh and stable run IDs without comparing unrelated UUIDs, and update the exact retraction wording assertion. |
| 3, 4 | T19 | Keep the machine MCP bridge available without changing project-tool reporting semantics. Bring actual launch config assertions in line with the approved Linux bridge. |
