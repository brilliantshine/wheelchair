---
slug: thread-1b49f9d45915
---

# How this works today

## End to end

```
Idea → mapper traces current flow → lead reads MAP → Spec → mechanics review
                                                        ↓
                                  Check Once Built → task/sub-lead → verifier
```

1. The mapper writes a flow with source pointers and names unread material (`protocol/app/mapper.md:31`, `protocol/templates/MAP.md:12`, `protocol/templates/MAP.md:36`). The lead waits for the result and reads MAP before relying on it (`protocol/app/lead.md:424`). The MAP template asks for Not checked, but this is not itself a lead resolution gate.
2. Mechanics attacks ambiguity, lifecycle gaps, contradictions and unverifiable criteria; Intent checks the idea and unnecessary heavy or duplicate validation (`protocol/app/reviewer.md:31`). A missing or contradictory design remains a finding; a plausible timing/provider interaction with a specified outcome can become Check Once Built (`protocol/app/reviewer.md:86`, `protocol/app/realism.md:32`). Lead records the row (`protocol/app/lead.md:708`); sub-lead assigns and checks it (`protocol/app/sub-lead.md:87`, `protocol/app/sub-lead.md:313`); verifier checks it against built code (`protocol/app/verifier.md:229`).
3. Workers choose the lightest proving layer, reuse owning tests and deterministic fixtures (`protocol/app/worker.md:52`); verifier runs Spec and picker checks and judges causes (`protocol/app/verifier.md:51`, `protocol/app/verifier.md:69`). The reusable testing standard has the same hygiene concerns (`protocol/testing.md:34`). Protocol ownership forbids a second overlapping gate and makes templates contracts (`protocol/AGENTS.md:20`). Any added duty needs a single owner and consistent handoff rather than parallel rules. `protocol/templates/PLAN.md:76` and `protocol/templates/MAP.md:36` are relevant contracts.

## What matters for this change

- PR #421 is merge `afd4ef707`; PR #422 is merge `720fea1c3`, with repair `896df4558`. The latter changed connector version acceptance, observation, launch, rollback and stream handling together (commit `896df4558`, diff). Kimi observation caches by executable and mtime and probes asynchronously (`connectors/kimi/machine.js:490`, `connectors/kimi/machine.js:500`); the scheduler waits for an in-progress version probe before recording `version_after` (`viewer/app/harness-update.js:36`). Native stream acceptance consumes a version and minimum (`connectors/native-stream.js:9`, `connectors/common.js:7`). The existing scheduler test (`viewer/test/app-harnesses.test.js:440`) and cache test (`machine/test/kimi.test.js:207`) cover separate pieces. A useful candidate is a controlled executable update/probe followed by real connector launch validation, for each relevant connector, with the executable boundary faked rather than replacing the observation-to-launch decision. Updater hardening remains in stub 1cf1b14f8e3f.
- Failed starts formerly removed newly created branches only for workers; the repair tracks whether the branch was created and cleans it on the single-repo failure path (`machine/service.js:1790`, `machine/service.js:2475`; commit `896df4558`). Multi-repo uses a separate transaction, excluded from that single-repo cleanup (`machine/service.js:2475`); its existing workspace test starts at `machine/test/multi-repo-workspace.test.js:62`. Extend the owning service fixture (`machine/test/service.test.js`) with allocation, injected failure, resource ownership and retry assertions, and compare the multi-repo sibling rather than assuming its cleanup is identical.
- Normal stdin backpressure is handled by an outbound queue and drain (`machine/lib/native/runner.js:168`, `machine/lib/native/runner.js:415`). Existing `machine/test/native-runner.test.js:3632` exercises parallel large replies; use that real stream seam as the model for concurrent payloads above the buffer, rather than a mock that simply returns success.
- `viewer/test/protocol-rules.test.js:328` checks lead/realism/sub-lead handoff wording and `:352` checks PLAN template alignment; these are regression tripwires, not proof of workflow execution. `test-support/test-map.json:314` and `:322` connect protocol roles and PLAN/COMPLETION templates to that test; MAP template and testing-standard changes need picker coverage checked explicitly. Native cross-suite mappings are at `test-support/test-map.json:2` and `:7`; add only edges the picker cannot infer (`CONTRIBUTING.md:102`).

## Problems found

The existing MAP template requires naming unchecked areas (`protocol/templates/MAP.md:36`), while the lead instruction explicitly requires reading MAP (`protocol/app/lead.md:427`); those passages do not specify resolving unchecked items on which the Spec depends. Review's current timing/provider Check Once Built rule assumes an implementable Spec (`protocol/app/realism.md:32`), so using it to defer a missing compatibility design would contradict its boundary.

## Not checked

The full PR #421 diff, every connector's launch and version parser, all rollback failure points, and the test picker's inferred dependency results were not exhaustively traced. Exact cross-connector fixture placement and any additional shared-map updates need further source inspection before a Spec relies on them.
