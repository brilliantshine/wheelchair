# Remediation 5 · project-lead attachments

## Full-run failures

Checked commit `288b4e858912ba86fd3a00949447e098195921f0`. Both independent verifiers passed first. The full runner exited 1.

```text
commit 288b4e858912ba86fd3a00949447e098195921f0
suite viewer-browser exit 1 seconds 1581
suite viewer-node exit 0 seconds 621
suite machine exit 1 seconds 804
suite test-support exit 0 seconds 81
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 75
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

### Must fix

- `viewer/test/app-assistant-popup.spec.js:631`, **keeps an open conversation across the breakpoint and returns focus**, failed in Chromium and Firefox. On opener activation, `.wc-asst-input` remained inactive after enabling. The same test passed all ten repetitions on comparison commit `16bca475165285b189c210b9c828c1637c15b5fe`.
- `viewer/test/app-project-lead.spec.js:1966`, **popup retains a committed take-back through project disconnect**, failed in Chromium. The pending array was empty when the test expected `q-disconnect-popup`. The test is new on this branch. Check the fixture’s disconnect fence before deciding whether this reflects a product failure.

### Confirmed on comparison commit

- `machine/test/name-guard.test.js`, **tool names do not dispatch outside connectors**, reports the identical Gemini-name strings at settings.js:2801 and :2803 in branch and comparison runs.
- `viewer/test/app-mockups.spec.js:2537`, **the legacy gallery row opens its viewed version in that version's order on the chosen screen and returns to its own link; the picture URL stays on the link**, failed in Chromium on the branch and one of five repeats on the comparison commit. Both report the 30-second `page.waitForURL` timeout waiting for navigation until `load` at line 2563. The comparison command was `npm --prefix viewer run test:browser -- test/app-mockups.spec.js --project chromium --grep 'the legacy gallery row opens its viewed version' --repeat-each=5`.

The next verifier round uses the failed full-run commit as picker base and explicitly reruns both failing branch test files.

## Task briefs

### T19

Project-lead-attachments T19, remediation of verification attempt 5 and full-run failure. Lead wc-e2825bec7f77-lead. Own the popup open and project-lead draft readiness path in viewer/pages/assistant-popup.js and a deterministic browser regression in viewer/test/app-assistant-popup.spec.js. T20 owns viewer/test/app-project-lead.spec.js. No mockups.

The repository full run on 288b4e858912ba86fd3a00949447e098195921f0 failed test/app-assistant-popup.spec.js:631, keeps an open conversation across the breakpoint and returns focus. Opening the popup from its launcher can call input.focus() when the project-lead draft is locked during IndexedDB readiness. The input becomes enabled afterward but stays inactive. Preserve launcher open focus intent and apply it once the same open conversation becomes ready, without stealing focus if the user moved to another control, closed the panel, changed conversation, or reopened in the meantime. Keep the existing write and Send guard until the shared draft is ready, the ordinary assistant path, and the return-to-launcher behavior. A deterministic test can hold the initial WCProjectLeadDraft read with a page init seam, check the still-disabled input, release the readiness promise, and assert focused enabled input. Also assert that a deliberate focus change or early close does not cause a later focus steal, using the smallest stable seam. Reproduce the failure before the fix and keep the original breakpoint test active. Run the exact existing browser test, the affected app-assistant-popup spec, the new focused regression and the required Spec browser gate, then git diff --check. Record choices and exact evidence. Stop if the same gate fails twice. No full run as worker.

### T20

Project-lead-attachments T20, remediation of verification attempt 5 and full-run failure. Lead wc-e2825bec7f77-lead. Own the disconnect recovery fixture in viewer/test/app-project-lead.spec.js only unless a product regression is proved. T19 owns popup focus and its regression in viewer/test/app-assistant-popup.spec.js, so avoid overlap. No mockups.

The full run on 288b4e858912ba86fd3a00949447e098195921f0 failed viewer/test/app-project-lead.spec.js popup retains a committed take-back through project disconnect. The fixture refuses a single by-ID replay and increments a counter before the 409 is delivered; under full-run scheduling a later replay can already recover and clear pending before the assertion reads it. Prove that sequence in the fixture, then hold the simulated disconnect until the test confirms the pending ID survives at least one 409. Allow recovery only after the assertion, drive it through the real route, and preserve the exact text, ordered chips, ACK, and one-ID assertions on both surfaces. A gate covering all recovery attempts while the simulated disconnect remains active is appropriate; avoid fixed delays. If the pending ID can clear while all non-ACK recovery replays are refused, report and fix the underlying scoped product issue instead of hiding it. Run exact focused browser repetitions plus the required Spec browser gate and git diff --check. Record before failure, final logs and choices. Stop if the same gate fails twice.
