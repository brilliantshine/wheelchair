# Verification remediation 2

Checked commit `e13a1c79b10bdd2ca705267549b7e276d2bbef0b`. Claude Opus 5.5 passed.
GPT-6.2 Sol confirmed the recovered queue order and shared card contract, and
reproduced these two remaining approval and privacy failures. Both are required.

## Verifier gaps

GAP: S1/S4 — A stale Start building press can launch a fresh builder after an earlier correction sends the plan back to review. In the isolated hub and machine fixture, the lead received the correction before the press and committed it with `status: ready-for-review`. The hub still launched a builder. The gate checks the press timestamp against drafting assignments and never checks the current plan revision or status. [Approval gate](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-6461754a2edb-verifier-4/viewer/app/planning.js:127) · [Probe log](/tmp/wc-1000/8d665a5f2c7d/wc-scratch-ANoiXb/queued-correction-approval-probe.log)

GAP: Check once built #3 — Browser chat with **Tool steps → Show** exposes private draft text when a later tool reads just the `report` field from the saved lookup JSON. The direct lookup and full JSON read stayed hidden. The isolated probe reproduced the leak because the extracted field no longer carries the privacy marker, violating S2. [Tool result filter](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-6461754a2edb-verifier-4/connectors/hub-common.js:164) · [Probe log](/tmp/wc-1000/8d665a5f2c7d/wc-scratch-ANoiXb/privacy-probe.log)

## Tasks

| Task | Objective | Ownership | Required validation |
|------|-----------|-----------|---------------------|
| T8 | Check the current plan when a delegated thread dispatches a build | Viewer approval and build-admission code and matching hub fixtures | Stale press after earlier correction and a valid fresh approval |
| T9 | Keep the saved report private even when a tool extracts its text | Chat transcript and public projection paths and matching chat and S4 fixtures | C3 with Tool steps Show and extracted actual draft text |
