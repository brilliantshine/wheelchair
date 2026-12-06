# Verification 2 remediation

Checked commit: `fc96c641afdab3d282f8ed607f65156fa6cee69f`

## Reported gaps

GAP: S2 Claude lifecycle and retention — With 30 nonworking children on a stopped parent, a delayed Claude start can be pruned before the hub applies its already-received stop. The child with the newest completion was missing from Agents. [Hub code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0ce570ef60dd-verifier-2/viewer/app/internal-agents.js:78) · [Authenticated reproduction](/tmp/wc-1000/3d510e0d24f6/wc-scratch-at58EG/claude-retention-hub.log)

GAP: S2/S3 sibling order — A finished deck sorts children using `created_at` alone. An Internal with a later `started_at` appeared ahead of its earlier managed sibling. [Viewer code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0ce570ef60dd-verifier-2/viewer/pages/agents.js:212) · [Browser reproduction](/tmp/wc-1000/3d510e0d24f6/wc-scratch-at58EG/deck-order-verified.log)

GAP: S3 phone mockup — At 390 × 844, the Lead and Worker role labels sit 23 px below their tile tops. The approved mockup places both at 15 px. [Capture measurements](/tmp/wc-1000/3d510e0d24f6/wc-scratch-at58EG/capture-spacing.log)

## Tasks

| Task | Objective | Ownership | Lane | Validation |
| --- | --- | --- | --- | --- |
| R6 | Reconcile a pending Claude completion before applying nonworking retention | Hub lifecycle and focused hub tests | GPT sub-lead | Hub replay and authenticated retention reproduction |
| R7 | Sort mixed Internal and managed deck children by their observation or creation time | Agents page and browser spec | GPT sub-lead | Chromium and Firefox managed deck case |
| R8 | Match the approved Lead and Worker role insets in the Internal phone tree | Agents styles | GPT sub-lead | 390 × 844 capture and role offsets |
