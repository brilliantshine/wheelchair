# Remediation 3 — Restart a live lead

Verified commit: 4568f0baf063b6f054e5734394930220c7564fe2

GAP: Preserve replacement failure events — A genuine pre-adoption `turn-failed` callback survived adoption, but a delayed `turn-ended` callback from the stopped outgoing lead marked the replacement’s failure card answered. [Event handler](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bdae4b20b824-verifier-3/viewer/app/sessions.js:1040) · [HTTP reproduction](/tmp/wc-1000/aa893e085b33/wc-scratch-tiAySo/old-end-callback.log:1)
GAP: Read-only recovery of an unanswered launch — Rare path: the machine started the exact replacement and the launch reply was lost. A temporary `401` on inspection committed the attempt to retirement. When authentication recovered, replay killed the eligible running replacement and reported failure. [Inspection handler](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bdae4b20b824-verifier-3/viewer/app/live-restart.js:676) · [HTTP reproduction](/tmp/wc-1000/aa893e085b33/wc-scratch-tiAySo/inspect-auth.log:1)
GAP: Recheck effective permissions at adoption — Rare path: changing the Claude permission mode during a Codex replacement’s launch retired that replacement even though its Codex sandbox mode stayed `sandboxed`. [Adoption check](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bdae4b20b824-verifier-3/viewer/app/live-restart.js:532) · [Codex launch options](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-bdae4b20b824-verifier-3/connectors/codex/machine.js:203) · [HTTP reproduction](/tmp/wc-1000/aa893e085b33/wc-scratch-tiAySo/effective-permissions-codex.log:1)
GAP: Picked multi-repo project-lead test — The existing start/restart fixture fails with “the machine did not answer the start; run the same command again.” The new `MachineService.start` call to `isRetiredStart` throws on the fixture’s receiver. The failure reproduced on the checked commit and the same file passed all 44 tests at the comparison commit. [Underlying error](/tmp/wc-1000/aa893e085b33/wc-scratch-tiAySo/picker-cause.log:2) · [Comparison run](/tmp/wc-1000/aa893e085b33/wc-scratch-tiAySo/compare.log)

## Tasks

| ID | Objective | Ownership | Validation |
|---|---|---|---|
| R11 | Restore the multi-repo project-lead startup fixture | multi-repo viewer test | multi-repo project tests |
| R12 | Preserve the replacement’s newer failure card through late callbacks | sessions.js and restart queue tests | restart queue and hub |
| R13 | Keep a nonconfirming launch inspection pending | live-restart.js and lifecycle tests | live restart, project removal and handoff |
| R14 | Compare the selected provider’s effective permission at adoption and during recovery | same ownership as R13 | live restart, project removal and handoff |

The prescribed suites and prior remediation checks passed. The picked multi-repo check failed on the verified commit and passed at the comparison commit. The two findings labeled rare exercise explicit launch confirmation and effective permission requirements.
