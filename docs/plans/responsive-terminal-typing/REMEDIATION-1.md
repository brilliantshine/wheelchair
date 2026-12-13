# Responsive terminal Typing remediation 1

The independent verifier passed `73b4877a4409a4f8a69bf2b24724981b1406bbb2`. The subsequent repository run on that revision found the following failures. The comparison commit is `bf1eb3150e30618012ea6a2d364c184764c3229b`.

GAP: Existing exact-pane integration fixtures — Nine Codex cases time out waiting for enrollment, the planning S4 case never settles its first question, and the Pi service case reports `session pane is not live` — `viewer/test/app-codex-missed-turn-end.test.js`, `viewer/test/app-planning-experience.test.js`, `machine/test/pi-turns.test.js`.
GAP: Light-mode Typing cursor fixture — The fake pane response has no Typing identity, and the test cannot reach the Typing switch's acquired state — `viewer/test/theme-rendering.spec.js`, “the terminal stays dark with a readable typing cursor in light mode.”

GAP: Firefox board keyboard fixture — The second keyboard visibility save did not disable the checkbox within 5 seconds — `viewer/test/app-project-board.spec.js:402`, expected disabled, received enabled.

The first gap shares the new physical-target contract. The three files pass on the comparison commit. A separate captured receipt in the Codex fixture can legitimately be buffered while another verifier owns its read. The test should wait for the exact receipt to become accepted and ended. The theme test also passes on the comparison commit.

## Remediation tasks

| Task | Deliverable | Retry command |
| --- | --- | --- |
| T9 | Model live pane metadata and qualified targets in Codex, Pi and planning fixtures. Preserve the existing real service assertions. | `npm --prefix viewer test -- test/app-codex-missed-turn-end.test.js test/app-planning-experience.test.js` and `bash machine/test/run.sh machine/test/pi-turns.test.js` |
| T10 | Model managed pane metadata, acquire and release in the theme fixture. Preserve cursor and colour assertions. | `npm --prefix viewer run test:browser -- test/theme-rendering.spec.js` |

| T11 | Investigate the browser fixture race, keep both focus assertions, and fix only a confirmed test synchronization issue. | `npm --prefix viewer run test:browser -- test/app-project-board.spec.js` |

The Firefox project board keyboard visibility case failed in the first full run and passed in isolation on both the checked revision and comparison. Re-run `npm --prefix viewer run test:browser -- test/app-project-board.spec.js` in the next independent verification. Its first failure is not accepted as a baseline failure.

The full machine suite's `tool names do not dispatch outside connectors` failure also occurs at comparison commit `bf1eb3150e30618012ea6a2d364c184764c3229b`. Running `bash machine/test/run.sh machine/test/name-guard.test.js machine/test/pi-turns.test.js` there produced the same deep-equality error at `machine/test/name-guard.test.js:143`, naming the same two pre-existing Gemini comparisons at `viewer/pages/settings.js:2801` and `:2803`. Both source files are unchanged in this build.

## First full-run evidence

```text
commit 73b4877a4409a4f8a69bf2b24724981b1406bbb2
suite viewer-browser exit 1 seconds 1374
suite viewer-node exit 1 seconds 476
suite machine exit 1 seconds 745
suite test-support exit 0 seconds 80
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 86
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 33
```

## Board comparison confirmation

The Firefox test `keyboard visibility save restores focus only when focus is lost` also failed on clean comparison commit `bf1eb3150e30618012ea6a2d364c184764c3229b`. Running `npm --prefix viewer run test:browser -- test/app-project-board.spec.js --project firefox --grep 'keyboard visibility save' --repeat-each 80 --workers 6` there got 79 passes and one failure. The failing run reached `viewer/test/app-project-board.spec.js:402:77` on the second Space, then timed out after 5,000 ms at `expect(locator).toBeDisabled()` for `Show Backlog in threads list`, expected disabled and received enabled. This matches the first full run's test and error. The fixture and board implementation are unchanged.
