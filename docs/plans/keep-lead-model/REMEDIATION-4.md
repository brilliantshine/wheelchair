# Verification attempt 4 remediation

Checked commit `070c2a62b6dd012427288d3a20ecf78c9ab8727f`.

Gemini passed. GPT closed both copied-rollout findings and identified two new races in normal replay.

## Findings as reported

> GAP: Spec 5, same-ID replay — Two overlapping protected requests with the same ID both pass the duplicate check before the asynchronous idle check finishes. Both are accepted and each respawns the pane. The HTTP fixture recorded `respawns: 2` at the checked commit and `respawns: 1` at the comparison commit. [Duplicate check](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-7/machine/service.js:1161) · [Idle check and acceptance](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-7/machine/service.js:1176) · [Fixture log](/tmp/wc-1000/0c6adfd4fdca/wc-scratch-6T2nBn/same-id-http.log)

— wc-8bab39972da9-verifier-7

> GAP: Specs 2 and 5, continuation replay — If the protected continuation finishes after its submit response is lost, the same-ID retry returns `done`. The hub clears the active submission ID and then unconditionally marks the lead busy. The fixture recorded `turnEnded: false`, no active submission, and the next user message still queued after the retry. The comparison commit never reaches this path because it does not start a protected switch. [Terminal acknowledgement handling](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-7/viewer/app/sessions.js:725) · [Busy state write](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-7/viewer/app/sessions.js:741) · [Fixture log](/tmp/wc-1000/0c6adfd4fdca/wc-scratch-6T2nBn/continuation-retry.log)

— wc-8bab39972da9-verifier-7

## Fixes

| Task | Objective | Owned files | Lane | Validation |
|---|---|---|---|---|
| R14 | Serialize protected switch admission so overlapping requests share a single operation | machine/service.js, machine/test/switch-http.test.js | GPT sub-lead integration | Machine HTTP, name guard and Check Once Built |
| R15 | Honor a terminal continuation receipt after a lost response | viewer/app/sessions.js, viewer/test/app-switch.test.js | GPT sub-lead integration | Hub and usage, ordinary compatibility |
## Acceptance

- R14 reproduces two admitted operations from overlapping authenticated POSTs with one switch ID. Admission is now serialized per machine session through the acceptance write, and pending submission state is checked again after asynchronous idle evidence. The fixture observes one operation, one tmux respawn and one ready event.
- R15 reproduces the same continuation ID being acknowledged as done after a lost response. A terminal receipt now ends that submit without starting another busy turn. The fixture observes one sent continuation record and delivery of the next queued message on retry.
- Both new tests failed before the repair. Both passed alongside Check Once Built after the repair.
