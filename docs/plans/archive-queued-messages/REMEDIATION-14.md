# Full-run remediation after verification round 14

Independent round 14 passed commit `03a4c6a88aa5ba9a05ab87d013f30b3e5c9ffb40`. Its accepted result is `4e258a67-8334-4fee-8264-b62e7d2e8404`. The full run subsequently reported two viewer regressions and one browser timeout. This commit is the picker base for the next independent verifier.

```text
commit 03a4c6a88aa5ba9a05ab87d013f30b3e5c9ffb40
suite viewer-browser exit 1 seconds 1351
suite viewer-node exit 1 seconds 420
suite machine exit 1 seconds 736
suite test-support exit 0 seconds 80
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 96
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

| Full-run finding | Remediation and exact retry coverage |
|---|---|
| `viewer/test/app-session-meta.test.js`, Archive records end times and preserves existing values on success and partial failure. The fixture had no `prepareCall` and raised a TypeError before its timestamp assertions. | The fixture supplies the status capability and prepared Archive transport. The unmodified fixture fails on the candidate and passes on the comparison commit. The repaired fixture exercises both outcome branches with the original assertions. Rerun the file. |
| `viewer/test/app-chat-stability.spec.js`, an entry hidden behind the composer is not the scroll anchor. Firefox reported a 193.15 px jump against a 2 px tolerance. | The immediate sticky measurement from the Archive browser change flushed layout before chat reconciliation. Measure after the chat DOM update and before restoration, in the same render. The Firefox failure reproduced eight times. Eight comparison repeats passed. Four scratch repeats passed for both this case and the pinned/header overlay case after moving the measurement. Rerun both specs. |
| `viewer/test/browser.spec.js`, no drawn arrow line passes through either box it connects, over every committed graph. Chromium exceeded the test's 60 s timeout. | The exact test passed in isolation on both commits. The graph set and renderer are identical for this change. Carry its named retry and use the full runner's supported browser worker setting of four for the next full run to reduce contention. The test and timeout are unchanged. |

The machine suite's connector-name guard failed on both the candidate and comparison commit with the same two existing settings branches. All six other whole suites completed with exit zero. [Full browser failure and summary](/tmp/wc-archive-build.PAHjdtXv/full-pass-14/viewer-browser.log) · [Full Node failure](/tmp/wc-archive-build.PAHjdtXv/full-pass-14/viewer-node.log) · [Graph candidate check](/tmp/wc-archive-build.PAHjdtXv/full-graph-candidate.log) · [Graph comparison check](/tmp/wc-archive-build.PAHjdtXv/full-graph-comparison.log)

The prepared machine input boundary, archive custody checks, and handoff follow-up division are unchanged by this full-run remediation.
