## Cause

The agent authorization checks in `machine/service.js:8830,9098,9102,9168,9172` throw unmarked errors before forwarding; `machine/lib/native/tools.js:843` also requires `refused` even when a session-start response carries the authoritative `agent_reason` marker. Marking the checks at their owner and accepting either marker at the session-start classifier preserves the reason at its source rather than guessing from a downstream 4xx.

## Work and tests

| Item | Evidence |
|---|---|
| Work 1 | Seven pre-effect checks use `refusal`: `machine/service.js:8830`, `machine/service.js:8831`, `machine/service.js:8834`, `machine/service.js:9098`, `machine/service.js:9102`, `machine/service.js:9168`, `machine/service.js:9172`. The existing import was moved to module scope at `machine/service.js:3`. |
| Work 2 | `machine/lib/native/tools.js:843` accepts either marker for a session start. |
| Work 3 | Claude and Codex parse the result at `viewer/test/app-native-special.test.js:66` and `viewer/test/app-native-special.test.js:165`; the hub proxy records project-lead requests at `viewer/test/app-native-special.test.js:273`, and the no-delivery and no-request assertions are at `viewer/test/app-native-special.test.js:292`. |
| Work 4 | Status and specific Codex startup text are asserted at `viewer/test/app-planning-remote-single.test.js:431`; the retirement and winner checks remain after it. |
| Test 1 | Real HTTP, all seven reasons, 403, marker and no hub calls: `machine/test/project-lead-delegation.test.js:1035`. Each marker was individually reverted; each mutation failed this test (exit 1), then was restored. |
| Test 2 | Real tool calls for message, helper start and consult reply through the real machine HTTP handler: `machine/test/project-lead-delegation.test.js:1074`, `machine/test/project-lead-delegation.test.js:1075`, and `machine/test/project-lead-delegation.test.js:1078`. |
| Test 3 | All three session-start marker combinations, including the same-attempt unknown text: `machine/test/native-runner.test.js:2098`. Reverting the classifier failed the test (exit 1), then it was restored. |
| Test 4 | Both native-special cases passed in the combined viewer run. Removing the read-only fence caused both cases to fail (exit 1; 4 pass, 2 fail); restored. The planning status assertion was mutated and failed (exit 1; 0 pass, 1 fail), then restored. The planning file cannot pass because of the independent receipt failure below. |

## Validation

Implementation commit: `bfd431a62`. Branch base: `97b08565e4cbc5c0166524858a61da79d4f58c75`.

- `node --test machine/test/project-lead-delegation.test.js machine/test/native-runner.test.js machine/test/service.test.js`: exit 0; 360 tests, 360 pass, 0 fail.
- `npm --prefix viewer test -- test/app-native-special.test.js test/app-planning-remote-single.test.js test/app-project-lead-helpers.test.js`: exit 1; 52 tests, 46 pass, 6 fail. Failing names: the six `a direct approval starts a guarded native build on the remote machine` variants (single/multi, stream and sandbox). After the new 422 assertion succeeds, `replacementReceipt(loser)` throws `session start was cancelled` at `viewer/test/app-planning-remote-single.test.js:435` instead of returning `retired`; the later retirement and winner assertions cannot be checked. The owner was notified.
- `npm --prefix viewer test -- test/app-planning-remote-single.test.js`: exit 1; 35 tests, 29 pass, the same 6 fail.
- `node test-support/pick-tests.js --base 97b08565e4cbc5c0166524858a61da79d4f58c75`: exit 0; selected 79 machine files plus viewer, browser and secret-helper commands. The requested machine command exited 1: 76 files passed, `screen.test.js` and `tool-machine-run.test.js` failed, and `base-switch.test.js` was stopped after 402 seconds without finishing.
- Standalone `node --test machine/test/screen.test.js`: exit 0; 48 tests, 47 pass, 0 fail, 1 skipped. `node --test machine/test/tool-machine-run.test.js`: exit 1; 15 tests, 14 pass, 1 fail (`machine runs enforce eligibility, discovery and live keys`); its old expected 403 body omits the new `agent_reason` field. `timeout 90s node --test machine/test/base-switch.test.js`: exit 124; no totals. These files are outside the assignment; the lead was notified.

## Decisions

- `machine/service.js`: moved the existing function-local `refusal` import to module scope because the assigned handlers cannot access the local import.
- `machine/test/project-lead-delegation.test.js`: combined the seven HTTP checks and three tool checks in one isolated machine/hub fixture.
- `viewer/test/app-native-special.test.js`: inserted a local HTTP proxy to record hub-bound project-lead requests during the follow-update check.
- `viewer/test/app-planning-remote-single.test.js`: asserted the complete Codex sentence using the local hostname, the machine name used by the isolated service.
