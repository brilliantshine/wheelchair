# Verification attempt 6

Checked commit `5d9be7ac45aee5dddf296d9a6fdcdb6de374219d`. Comparison commit `fa073ec815d6dca839bf80b7d9cdac625a4e2d44`.

## Surviving credential evidence findings

GAP: Spec 1, complete Kimi OAuth credentials — A managed OAuth record with no `storage` field produces `signed_out` and directs the waiting lead to sign in to `default-kimi`. Wheelchair assumes `file` when the field is absent, but Kimi Code 2.6.3 requires it. [Connector](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9979df47138b-verifier-7/connectors/kimi/machine.js:44) · [Reproduction](/tmp/wc-1000/0374bc686798/wc-scratch-8s6a0n/kimi-qualification.log:3) · [Kimi 2.6.3 schema](https://github.com/MoonshotAI/kimi-code/blob/b0de2fbd2de04d87689225aafd3912e5d193b62d/packages/agent-core-v2/src/app/kosongConfig/configSection.ts#L37-L41)

GAP: Spec 1, alternate Kimi credentials — The same sign-in instruction appears when the configured model has its own API key and the managed OAuth file is absent. Kimi resolves the model’s API key before the provider’s OAuth reference, so the missing file cannot confirm sign-out. [Connector](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9979df47138b-verifier-7/connectors/kimi/machine.js:30) · [Reproduction](/tmp/wc-1000/0374bc686798/wc-scratch-8s6a0n/kimi-qualification.log:2) · [Kimi 2.6.3 credential resolution](https://github.com/MoonshotAI/kimi-code/blob/b0de2fbd2de04d87689225aafd3912e5d193b62d/packages/agent-core-v2/src/llm-adapter/model/model-auth.ts#L22-L42)

The Kimi credential-evidence gap survived two corrective attempts, T14 and T16. The documented provider configuration passed, as did the earlier malformed-input and unsupported-storage tests. The upstream schema requires OAuth storage explicitly, and its effective credential resolution also accounts for the model's credential. The lead needs a scope decision for the evidence design before another fix attempt.

Spec selection and switching passed 131 tests, machine and connectors passed 208, hub lifecycle passed 336, and the pop-up fixture passed in Chromium and Firefox. The Settings and Threads browser suites passed 469 tests with two skipped. Their one Chromium phone S4 failure reproduced with the same assertion at the comparison commit. The full suite awaits a passing independent verdict.

## Scope decision

Collin chose “Use confirmed absence only.” Decision 22 limits Kimi sign-out evidence to inventory that confirms the configured managed named slot is missing. An existing setup with missing OAuth storage or a model API key stays unknown for the sign-in diagnosis. T18 covers both reproductions and an eligible confirmed missing slot while preserving the legacy scheduler.
