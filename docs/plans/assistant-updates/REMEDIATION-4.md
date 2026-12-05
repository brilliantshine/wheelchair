# Full run on verification attempt 4

Failed full-run commit `d64a1835bc7530aa88ab78de1ca3477b9b188332`. The viewer Node and browser suites exited 1. The feature commit stayed fixed during the full run.

- GAP: Project removal — Five existing cases in `viewer/test/app-remove-project.test.js` fail with `Cannot read properties of undefined (reading 'values')`. The removal admission path eagerly calls the consultation settings callback on callers that do not have a consultation registry. The comparison commit passed these cases.

Retry command for the new failure: `node --test viewer/test/app-remove-project.test.js`.

| Task | Objective | Ownership | Validation |
|---|---|---|---|
| T17 | Invalidate consultations at project removal without changing the removal contract | routes, consultation lifecycle hooks and removal fixtures | Failed removal test file and focused consultation regression tests |

T17 runs on worker wc-19c7d51c7f55-worker-18, Standard GPT gpt-6.1-terra. Its branch is isolated from the running full suite.

The comparison clone at `f6c9962db99a3b0eb89bd5246438967f6f27e22f` reproduced the snapshot mismatch in `viewer/test/app-snapshot.test.js:76` with additional `board_lane` and `show_in_threads` fields. Its targeted browser comparison also reproduced the existing Chromium timeouts in `viewer/test/app-asides.spec.js:51` (30 s, page closes during unrouteAll) and `viewer/test/app-hidden-tabs.spec.js:79` (30 s, thread list intercepts the aside click).

The comparison clone also reproduced the phone double-tap assertion in `viewer/test/app-threads.spec.js:971` (generic Answered instead of the picked option) and the stage-count assertion in `viewer/test/background-rendering.spec.js:285` at both widths in Chromium and Firefox (nine groups instead of eight).

The full run finished with this summary.

```text
commit d64a1835bc7530aa88ab78de1ca3477b9b188332
suite viewer-browser exit 1 seconds 797
suite viewer-node exit 1 seconds 185
suite machine exit 0 seconds 199
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 51
suite sudo-helper exit 0 seconds 9
```

The comparison Firefox stress run also reproduced `viewer/test/browser.spec.js:2442` with the same `route.fetch: connect ECONNREFUSED` during the legacy verdict fixture. The comparison runs used a clean checkout of the stated merge-base and isolated test servers.
