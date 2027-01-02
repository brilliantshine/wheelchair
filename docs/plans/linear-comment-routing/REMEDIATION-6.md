# Remediation 6

The full run on `0e4eff7a1427355b5e14d1488468a29e00de8cae`, after both independent verifiers passed, reported the following.

```text
commit 0e4eff7a1427355b5e14d1488468a29e00de8cae
suite viewer-browser exit 1 seconds 1203
suite viewer-node exit 1 seconds 610
suite machine exit 1 seconds 721
suite test-support exit 1 seconds 73
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 19
suite install exit 0 seconds 44
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 37
```

- `machine/test/native-runner.test.js`, native command profiles: the expected thread-lead inventory lacks `wheelchair_linear_comment`, reported as the extra key for `claude/lead`. Same assertion passed at comparison commit `dd3d427cbc46686ad6ccddab3a0798de1ff63bb4`.
- `test-support/test/pick-tests.test.js`, tracked map entries and split session reader assertions: `glob matches no tracked file` for the nested alternatives, and `viewer/test/linear-hub.test.js requires ../app/sessions/delivery-gates but is missing from the entry`.
- `viewer/test/app-hub.test.js`, full run exit 1 with 77/78 tests and the first error outside the runner's retained tail. Direct, traced, and cached reruns passed 78/78.
- `machine/test/service.test.js` and `machine/test/screen.test.js` failed the initial concurrent run and passed together with the same cached runner and a single Node worker. A separate raw check reproduced the service first-message readiness assertion with the same `starting` versus `ready` mismatch on the candidate and comparison commit.
- `viewer/test/app-mockup-split.spec.js` passed its complete cached-run retry. The Firefox desktop history-row position check in `viewer/test/app-mockups.spec.js` failed with the same expected maximum of 1 and measured movement of 40.4000244140625 at the comparison commit.

## T14 — Update the exact native lead tool inventory

**Cause.** The feature adds a scoped tool to the lead profile, while the test enumerates every profile name explicitly. Update the assertion at its owner. Keep the restricted profile lists intact.

## T15 — Map the comment test readers correctly

**Cause.** The picker does not support nested brace alternatives, and the new real hub regression imports the split delivery gate without being mapped to the sessions family. Use flat alternatives and add the real hub test to both the front-door and split session entries. Rerun the picker suite and all failing full-run files.
