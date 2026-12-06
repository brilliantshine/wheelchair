# Verification attempt 7

Antigravity Gemini 4 Neon verified `e4eb0e8582d6af62e41411aa5400626e787519a1`. Comparison commit `fa073ec815d6dca839bf80b7d9cdac625a4e2d44`.

## Full-run failure

GAP: `machine/test/char-service-branches.test.js:202` still expects only legacy version fields. A recognized Kimi version adds the optional `tool_observation: "ready"` field, making the deep equality fail. The same fixture passes all 12 tests on the comparison commit and reproduces the readiness-field mismatch in isolation on the candidate. Update the exact status assertions to reflect the explicit evidence contract for Kimi and Pi, while retaining their legacy field checks and the unknown evidence for the unrecognized sample versions of the other tools.

The viewer Node snapshot failure and the seven browser failures matched the same tests and errors on the comparison commit. The fixture failure is the sole new failure.

Retry command: `node --test machine/test/char-service-branches.test.js`. Use the failed commit as the retry picker's base. Run the full suite after the retry verifier passes.
