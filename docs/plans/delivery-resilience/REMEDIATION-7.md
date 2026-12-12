# Verification 7 remediation

Both providers checked `e268e53348c434050cec609d4a74cbc5cb431094`. GPT passed under `55535c01-601c-4f05-84bd-9318a59be246`. Claude reported FAIL under `ca3e554b-8e98-460a-bcb0-ef8fecfe577c`. Both reports were enrolled at `delivery-resilience-verify7-checkpoint`. Both verifiers passed the machine and viewer Spec commands and all 330 browser cases. Their comparison is `90c8beafbaec339d408874c2dde23b67ce53844a`.

## Findings

GAP: Picker-selected viewer files, `viewer/test/app-durable-lead-delivery.test.js` — `R3-D: legacy completion advances the ordinary queue` (`viewer/test/app-durable-lead-delivery.test.js:1970`) fails intermittently on this branch and never failed at the comparison commit. The assertion at `:1981` expects an empty queue straight after the machine receives the second legacy submit. On this branch the queue entry is removed only after the submit reply, which comes later because the reply is now handled outside the thread lock. — In the picker viewer run it failed with `1 !== 0`. It passed 6 of 6 isolated runs on each tree. With 10 copies running in parallel it failed 3 of 60 here with the same error and 0 of 60 at 90c8beafb. A probe on a scratch copy that waits for settlement passed 60 of 60: the queue emptied 26–27 ms after the second submit and there were exactly 2 submits. So the product works and the test asserts too early, but by the comparison rule this is the branch's failure. The same file's Spec command run (Spec command 2, 93/93) passed.

GAP: Picker-selected viewer files, `viewer/test/app-agy-succession.test.js` — `a Gemini gated restart does not allocate another ID while the fresh catalog still omits its configured model` (`viewer/test/app-agy-succession.test.js:442`) fails intermittently with `fresh catalog read` at `:459`. The fixture runs five quick `retryQueues()` ticks. On this branch `retryQueues` returns at once when the thread already has a retry pass in flight or is locked (`viewer/app/sessions.js:4254-4255`), so under load all five ticks can be skipped. — It failed once in the picker run. It passed 3 of 3 isolated runs on each tree. Under 10-way parallel load it failed 4 of 40 here and 0 of 40 at 90c8beafb. A probe adding ticks until the catalog read happens passed 60 of 60: one extra tick (15 ms) was always enough, and starts stayed at 1. Again the product is correct and the fixture expects the old timing.

## Repairs

| Task | Change | Validation |
|---|---|---|
| R1 | Wait for the second legacy input's durable queue settlement. Keep the assert for exactly two submits and an empty queue. | Both isolated cases passed. The paired tests passed under six concurrent isolated runs, 12 tests total. |
| R2 | Wait for a fresh model catalog read and the pending reason across the gated restart's asynchronous attempts. Keep the single-start assertion while the configured model is missing. | Same paired check under concurrent load. Four isolated comparison runs passed both cases. |

The fixture fixes are at `ea0a01cff3184bf40572645bd18d30666320c5db`. Independent verification found the expected product effects in both cases. The earlier ordered startup sequence, exact two-thread replay, Pi completion, guide references and launch checks passed in this round.
