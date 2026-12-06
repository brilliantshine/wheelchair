# Remediation 3

Checked commit `418e203e7868caa73fed12b83719c02ce4e16319`. Comparison commit `fa073ec815d6dca839bf80b7d9cdac625a4e2d44`. Both prior rounds’ regressions passed.

## Verifier findings

GAP: Spec 1, Antigravity readiness — The installed `agy --version` exited 0 and printed `1.5.25`, but the connector requires an `Antigravity ` prefix. In an isolated run, `agy models` confirmed sign-out and the balancer still returned the generic wait without a sign-in request. [Connector](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9979df47138b-verifier-4/connectors/agy/machine.js:347) · [Reproduction](/tmp/wc-1000/8539c1af431d/wc-scratch-8UP4eH/agy-diagnosis.log)

GAP: Spec 1, malformed version evidence — The new tool observations classify malformed versions as `ready` or `outdated`. For example, Pi `1.5.02` returned `ready` and Kimi `2.06.2` returned `outdated`. Either classification can change whether the hub offers sign-in. [Probe results](/tmp/wc-1000/8539c1af431d/wc-scratch-8UP4eH/malformed-versions.log)

GAP: Spec 2, request clearance — A Claude sign-in card stayed open and the thread still showed “Waiting for sign-in” after a fresh reading put Claude at capacity and the GPT fallback’s tool status became unknown. The balancer returned before checking capacity, so the known loss of room never reached request reconciliation. [Balancer](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9979df47138b-verifier-4/viewer/app/balancer.js:72) · [Reproduction](/tmp/wc-1000/8539c1af431d/wc-scratch-8UP4eH/capacity-diagnosis.log)

The installed tool's successful version, handling of malformed version output, and changed capacity all affect the approved sign-in diagnosis in ordinary use. The comparison commit reproduced Chromium phone S4. A separate Firefox timeout passed on four focused candidate reruns and the comparison file.

## Tasks

- T12. Recognize the installed Antigravity version format and reject malformed tool versions in the explicit readiness evidence. Own the connector version evidence and machine tests. Preserve existing scheduler and launch fields.
- T13. Clear a previously actionable sign-in request when a known capacity reading shows the account cannot run after sign-in. Own hub diagnosis and focused lifecycle tests. Preserve the ordinary wait and transient-unknown handling.
