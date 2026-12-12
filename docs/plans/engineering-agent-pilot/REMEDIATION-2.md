# Full-run retry

The independent documentation verifiers both passed on this commit. The full runner then recorded this summary.

```text
commit f790c600a7a985e9a9eb68c4ba92a2dd3af04a59
suite viewer-browser exit 1 seconds 2128
suite viewer-node exit 1 seconds 710
suite machine exit 1 seconds 1153
suite test-support exit 0 seconds 158
suite sensitivity exit 0 seconds 11
suite codex exit 0 seconds 48
suite install exit 0 seconds 96
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

## Full-run reconciliation

The first full test run used the default six browser workers and six Node jobs. The approved scope is documentation and plan records. The failed test files, viewer runtime and machine runtime are identical to the comparison commit. The graph sweep also visits the already-approved pilot artifact.

Comparison result at `5f5ef6a524c7c559560e5d37ced7a71830df3384`:

| Test and configuration | Full-run result | Comparison result |
|---|---|---|
| `app-accounts.spec.js:748,756,763`, Chromium and Firefox | `#lead-wait` text started with `Sat` after `about`, where the assertion requires a digit | Same six failed assertions in the same browser configurations |
| `machine/test/name-guard.test.js:143` | Deep equality failed on the two Gemini provider references at `viewer/pages/settings.js:2801,2803` | Same test and actual values |
| `browser.spec.js:2158`, Chromium | Graph sweep timed out at 60 seconds | Same test and timeout with two parallel invocations |
| `browser.spec.js:2158`, Firefox | Graph sweep timed out at 60 seconds | Both separate Firefox repeats passed. Chromium reproduced the test and timeout. |
| `app-project-board.spec.js:416`, Chromium | `.board-card` count was zero, expected two | Targeted and file runs passed this case |
| `app-project-board.spec.js:397`, Firefox | Backlog visibility control was enabled, expected disabled | Firefox reruns passed. Chromium reproduced the same assertion. |
| `app-thread-header-menu.spec.js:1083`, Firefox | `route.fetch` got `ECONNRESET` | Passed |
| `app-views.spec.js:156`, Firefox desktop | Expected the pan/zoom displacement to be at most one pixel, received 1171 | Passed |
| `app-views.spec.js:356`, Firefox desktop | Element detached during `scrollIntoViewIfNeeded` | Failed with a different error, a null bounding box |
| `background-rendering.spec.js:109`, Firefox | The appearance test hit its 30-second timeout | Passed |
| `viewer/test/app-polling-index.test.js:387` | Three enumerations instead of two in the pending full-pass test | File run and 76 targeted repeats passed |

The initial run does not establish full-run coverage. Recheck the unresolved cases through independent verification using the failed commit as picker base. Repeat the full run only after that verification passes. Use fewer browser workers on the retry to reduce concurrent test load. This preserves the suite set and does not modify runtime, tests or the pilot instructions.

Retry commands for full-run failures on f790c600a7a985e9a9eb68c4ba92a2dd3af04a59. Diagnostics are in docs/plans/engineering-agent-pilot/REMEDIATION-2.md. Run these exact commands once, with separate output locations if tooling needs them.

- npm --prefix viewer test -- test/app-polling-index.test.js
- npm --prefix viewer run test:browser -- app-project-board.spec.js --project=chromium --grep 'stale board refresh cannot clobber concurrent lane saves' --workers=1
- npm --prefix viewer run test:browser -- app-project-board.spec.js app-thread-header-menu.spec.js app-views.spec.js background-rendering.spec.js browser.spec.js --project=firefox --grep 'keyboard visibility save restores focus only when focus is lost|with sessionStorage unusable, the receipt still holds the thread archived against older reads|tree viewport supports pan, zoom, refresh, selection and terminal|dense succession children do not overlap or obstruct connectors|shared pages and standalone or framed documents use the expected appearance|no drawn arrow' --workers=1
