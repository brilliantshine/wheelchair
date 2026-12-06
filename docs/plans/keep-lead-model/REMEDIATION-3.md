# Verification attempt 3 remediation

Checked commit `a94b3737e67914b7a005556fd59917c53452beda`.

Gemini passed. GPT confirmed that the previous compatibility gaps were resolved and found two new issues involving copied rollout history.

## Findings as reported

> GAP: Specs 1 and 3, quota origin across an ordinary switch — The replacement pane can publish an unread source-account quota row as its own. The switch records the end of the copied rollout as the pane baseline, but the quota scan starts at the older usage cursor. A fixture with an unread 100% source reading and a reserve-only replacement reading returned the source cap as ordinary quota for the replacement. The comparison commit passed the same fixture. [Switch copy and baseline](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-5/machine/service.js:1313) · [Quota scan](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-5/connectors/codex/machine.js:437) · [Account attribution](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-5/machine/service.js:2640)

— wc-8bab39972da9-verifier-5

> GAP: Spec 4, original effort on a subsequent downgrade — With a blank hub pin, a replacement launched with machine-confirmed `high` can next request `low` if its first turn falls back and the copied rollout’s last assigned-model context predates that launch. The hub overwrites the saved effort with the historical value, then sends it explicitly, taking precedence over the machine’s recorded launch override. The fixture recorded `priorRestored: high`, `saved: low`, `nextRequest: low`. The comparison commit has no protected recovery module. [Historical lookup](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-5/connectors/codex/machine.js:289) · [Hub overwrite](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-5/viewer/app/lead-recovery.js:292) · [Machine precedence](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-5/machine/service.js:1178)

— wc-8bab39972da9-verifier-5

## Fixes

| Task | Objective | Owned files | Lane | Validation |
|---|---|---|---|---|
| R12 | Keep the replacement pane quota scan after its rollout boundary | connectors/codex/machine.js, machine/test/codex-lead-recovery.test.js | Gemini | Connector and service |
| R13 | Keep documented launch effort ahead of historical rollout effort | machine/service.js, viewer/app/lead-recovery.js, viewer/test/app-switch.test.js | Gemini | Hub and usage, machine switch HTTP |
## Dispatch

- R12 was assigned to `wc-8bab39972da9-worker-8`, Gemini gemini-4-hydrogen.
- R13 was assigned to `wc-8bab39972da9-worker-7`, Gemini gemini-4-hydrogen.

## Acceptance

- R13 accepted (band: scout). The originating pane's validated explicit effort is optional on the event. A confirmed switch is used only for its matching destination account and generation. The acceptance command passed 90 tests, including evidence with and without explicit launch effort and delayed evidence from the preceding pane.
- R12 accepted (band: scout). The quota scan starts after the later of the usage cursor and the active pane's copied rollout boundary. The per-turn model lookup remains independent. The connector and machine service suites passed 168 checks.
