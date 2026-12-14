# Verification attempt 3 remediation

Checked commit `e350e3ac2d2ed5b3c78ee32d9a1d285957c3052a`. Independent verification returned PASS. The full repository run reproduced the known account-display cases and name-guard error at comparison commit `16bca475165285b189c210b9c828c1637c15b5fe`. Two Firefox fixture failures from the full run did not reproduce in focused or full-file baseline repeats.

GAP: Archive receipt browser fixture — an ordinary intercepted chat response reached the fixture without a full thread and raised `TypeError: Cannot convert undefined or null to object`. The reopened thread stayed archived in the fixture — `viewer/test/helpers/archive-confirm-fixture.js:48`, `viewer/test/app-ui.spec.js:1211`.

GAP: Agents layout browser fixture — a box was detached during the connector-measurement loop, causing `locator.scrollIntoViewIfNeeded: Element is not attached to the DOM` — `viewer/test/app-views.spec.js:382`, `:399`.

Retry both failing test files during independent verification with this failed commit as the picker base. The full run's unedited output follows.

```text
commit e350e3ac2d2ed5b3c78ee32d9a1d285957c3052a
suite viewer-browser exit 1 seconds 1736
suite viewer-node exit 0 seconds 559
suite machine exit 1 seconds 956
suite test-support exit 0 seconds 113
suite sensitivity exit 0 seconds 6
suite codex exit 0 seconds 24
suite install exit 0 seconds 105
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 35
```

## R6
Task R6 in docs/plans/project-lead-memory/REMEDIATION-3.md. Read approved PLAN, repo law and viewer router. On e350e3ac2 the full Firefox run failed viewer/test/app-ui.spec.js:1211 because archive-confirm-fixture.js:48 attempted to assign fixture fields to a missing json.thread; archived badge remained. Same named test passed repeated and full-file targeted baselines on comparison 16bca475165285b189c210b9c828c1637c15b5fe and passed focused repeats on e350e3ac2, so Full requires correcting the fixture's response-shape assumption. Use the existing fetchUnconditionalChat helper in viewer/test/helpers/app-threads-world.js for the ordinary intercepted snapshot, which removes compact and pending parameters and the conditional validator when a full JSON thread is required. Preserve explicit held 304, archive incarnation, response headers and existing assertions. If a fuller check shows a different fault, fix precisely and report why. Do not change product behavior or weaken assertion timeouts. Own viewer/test/helpers/archive-confirm-fixture.js, targeted tests only as needed, and reports/R6.md. Run all confirmed Archive browser tests with both configured engines and specifically repeat the reopened-thread Firefox case. Submit the canonical result JSON card before ending.

## R7
Task R7 in docs/plans/project-lead-memory/REMEDIATION-3.md. Read approved PLAN, repo law and viewer router. On e350e3ac2 the full Firefox run failed viewer/test/app-views.spec.js:382 dense succession children do not overlap or obstruct connectors at line 399, where a live Agents rerender detached a box during scrollIntoViewIfNeeded. The same named test passed repeated baseline and targeted full-file baseline on 16bca475165285b189c210b9c828c1637c15b5fe and targeted repeats on e350e3ac2. Make the geometry assertions deterministic through a single synchronous DOM evaluation after the expected tree is visible, or hold later /api/agents responses for this static fixture during measurement. Retain every existing invariant for hit testing, pair overlap, connector crossing and assertion depth. Avoid changes to application behavior, global timeouts or retry policy. Own viewer/test/app-views.spec.js and reports/R7.md only. Run the relevant test with both configured engines and repeat the failing Firefox case. Submit the canonical result JSON card before ending.
