# Verification 1 remediation

Checked commit: `29c12a26763b697bd96bf7ab9f0cd89ea6682dcd`

## Reported gaps

GAP: S1/S2 Kimi unknown status — A compatible child wire with a matching `turn.ended` row and an unrecognized reason produced zero child events. The row establishes the child’s existence, so the tile should show **No status reported**. [Connector](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0ce570ef60dd-verifier/connectors/kimi/machine.js:130) · [Reproduction log](/tmp/wc-1000/01bef7c5ccf6/wc-scratch-GsbTm7/gaps.log)

GAP: S2 nonworking retention — A delayed start delivered after the parent stopped left 31 nonworking children. Retention counts the entry as working while the public projection shows it as unknown. [Retention](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0ce570ef60dd-verifier/viewer/app/internal-agents.js:47) · [Reproduction log](/tmp/wc-1000/01bef7c5ccf6/wc-scratch-GsbTm7/gaps.log)

GAP: S2 stale delivery — An older run’s terminal event changed the current child’s title from `Subagent` to `Old run`. The hub applies the label before checking whether the event is stale. [Hub code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0ce570ef60dd-verifier/viewer/app/internal-agents.js:89) · [Reproduction log](/tmp/wc-1000/01bef7c5ccf6/wc-scratch-GsbTm7/gaps.log)

GAP: S3 desktop mockup — The no-terminal note starts 14 px below its approved position with **Explore** selected and Working. [Capture measurements](/tmp/wc-1000/01bef7c5ccf6/wc-scratch-GsbTm7/capture.log)

GAP: S3 phone mockup — At the mockup’s scroll position, the Explore tile starts 9 px lower and its **Internal** label starts 17 px lower. [Capture measurements](/tmp/wc-1000/01bef7c5ccf6/wc-scratch-GsbTm7/capture.log)

## Tasks

| Task | Objective | Ownership | Lane | Validation |
| --- | --- | --- | --- | --- |
| R1 | Use a matching Kimi end row with an unknown reason as existence evidence, preserving known lifecycle state | Kimi connector and machine tests | GPT sub-lead | Targeted machine and hub checks |
| R2 | Apply the nonworking retention cap to child starts delivered after confirmed parent exit | Hub lifecycle and focused hub tests | GPT sub-lead | Targeted hub checks |
| R3 | Apply child labels only when the evidence is current | Hub lifecycle and focused hub tests | GPT sub-lead | Targeted hub checks |
| R4 | Align selected Internal desktop details with the approved spacing | Agents styles and captures | GPT sub-lead | Desktop Chromium screenshot at 1280 × 800 |
| R5 | Align the Internal phone list and labels with the approved spacing | Agents styles and captures | GPT sub-lead | Phone Chromium screenshot at 390 × 844 |
