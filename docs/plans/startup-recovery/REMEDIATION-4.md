# Remediation 4

Checked commit `35c9861c2b8fd46ae56d45a355f73356304843cb`. Comparison commit `fa073ec815d6dca839bf80b7d9cdac625a4e2d44`. All earlier regression cases passed.

## Verifier findings

GAP: Spec 1, conservative Kimi login evidence — An unsupported OAuth `storage` value or a nonempty configured `api_key` still produces `signed_out`. An isolated Kimi-only lead then receives a sign-in target. The credential file check cannot establish sign-out for those configurations. [Connector](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9979df47138b-verifier-5/connectors/kimi/machine.js:95) · [Reproduction](/tmp/wc-1000/05187f1f3f16/wc-scratch-vwR8iH/adversarial-selection.log)

GAP: Spec 1, named credential isolation — The Claude manifest treats named credentials as directory-isolated on every machine. The repository documents that Claude accounts can share a macOS login. A hub fixture modeling that case asked for sign-in based solely on the missing named folder. I checked the documented behavior and the hub inference using a Linux fixture. [Manifest](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9979df47138b-verifier-5/connectors/claude/manifest.js:4) · [macOS documentation](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9979df47138b-verifier-5/README.md:92) · [Fixture](/tmp/wc-1000/05187f1f3f16/wc-scratch-vwR8iH/other-regressions.log)

GAP: Spec 1, Kimi targeted validation — Two new tests require `tomllib`, while the installer accepts `python3` without checking for that module. A shim simulating the missing module produced 37 passes and two failures on the candidate. The same run on the comparison commit passed all 35 tests. [Candidate log](/tmp/wc-1000/05187f1f3f16/wc-scratch-vwR8iH/kimi-no-tomllib.log) · [Comparison log](/tmp/wc-1000/05187f1f3f16/wc-scratch-vwR8iH/comparison-kimi-no-tomllib.log)

GAP: Spec 1 and 2, capacity after sign-in — Rare path: with a persisted `limited_until` for OpenRouter, the scheduler skips the account even when signed in, but the diagnosis still offers sign-in. Adding that reading to an existing request while the GPT fallback became unknown left the card open and the thread showing “Waiting for sign-in.” The fixture injected the reading into hub state. [Scheduler](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9979df47138b-verifier-5/viewer/app/usage.js:144) · [Reproduction](/tmp/wc-1000/05187f1f3f16/wc-scratch-vwR8iH/other-regressions.log)

The first three findings affect supported credential or Python configurations. The OpenRouter case requires an injected persisted limit reading for a spending connector whose normal readings have no usage windows or limit events. It is recorded as an accepted rare path in the plan and is outside these corrective tasks. The comparison again reproduced Chromium phone S4.

## Tasks

- T14. Require the documented Kimi file-backed OAuth method before asserting sign-in evidence from a file and make focused tests cover both available and unavailable optional TOML validation. Own only the Kimi connector and tests.
- T15. Keep Claude unseeded slots unknown without an isolation guarantee. Own the Claude connector manifest, its registry projection and contract/diagnosis tests.
