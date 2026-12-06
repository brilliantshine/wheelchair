# Remediation 1

Checked commit `41d2b87047c1c23d40db77ea7d72be4a9ef494d5`. Comparison commit `fa073ec815d6dca839bf80b7d9cdac625a4e2d44`.

## Verifier findings

GAP: Spec 1, conservative login evidence — Kimi reports confirmed sign-out for malformed configuration. An unfinished TOML table, an unclosed array, and an invalid OAuth host with a missing credential file each produced `login_observation: "signed_out"` — `connectors/kimi/machine.js:63`, `connectors/kimi/machine.js:70`, `connectors/kimi/machine.js:125`.

GAP: Spec 2, request reconciliation after preflight — The fallback account selection can conclusively clear a sign-in diagnosis while leaving the old request open. In an isolated retry, the fallback confirmed that Claude had signed in and was at capacity, but both “Sign in to Claude” and “Codex preflight failed” remained open — `viewer/app/sessions.js:385`, `viewer/app/sessions.js:399`.

GAP: Spec 2, clearing a request whose target is no longer actionable — When the requested tool is confirmed missing and another eligible tool has unknown readiness, the old request and “Waiting for sign-in” persist. The isolated retry reproduced this with Claude missing and GPT readiness unknown — `viewer/app/balancer.js:63`, `viewer/app/balancer.js:70`, `viewer/app/signin-requests.js:69`.

GAP: Spec 1, preserving Codex preflight handling — Rare path: if the preflight script cannot spawn, the machine now serializes the spawn error as an object. The same isolated refusal reached the hub as `[object Object]` on the candidate and `machine refused request` on the comparison commit — `machine/service.js:158`, `machine/service.js:2894`, `viewer/app/machine-client.js:84`.

The first three findings affect ordinary retries or probe input the Spec explicitly treats as unknown. The fourth comes from widening the shared command result and affects the normal machine preflight response as well as the verifier's rare spawn-error example. Restore the legacy response shape for all callers. The Chromium phone S4 result matches the same assertion at the comparison commit.

## Tasks

- T6. Reconcile conclusive fallback evidence and known unavailability of the current instruction. Own viewer session selection/reconciliation and their focused tests. Check the real balancer and fake machine fixtures for both cases with the existing refusal path.
- T7. Treat malformed and unsupported Kimi login inputs as unknown. Own the Kimi connector and its tests. Keep legacy login status fields and cover each input from the verifier.
- T8. Keep detailed subprocess observations confined to the tool-status checks. Own machine service and its service test. Assert the existing success and failure shape of preflight and preserve tool-status observations.
