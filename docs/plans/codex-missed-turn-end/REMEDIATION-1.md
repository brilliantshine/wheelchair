# Verification attempt 1 remediation

Checked commit `4171019f0aa88727a5621e5046471c6ab5762abf`.

GAP: Bounded rollout evidence — One recovery poll read 132,545,008 bytes against a 262,144-byte budget. The scanner rereads the remaining window for every row and debits only the bytes it advances past, so dense rollouts can stall unrelated machine work during the synchronous scan — [managed-turn.js](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-9a0ded45f298-verifier/connectors/codex/managed-turn.js:175), [synthetic probe output](/tmp/wc-1000/e65c0cd5cce7/wc-scratch-taSBJY/budget.log).

The finding applies to an ordinary long Codex turn and must be fixed. Both verifiers passed the approved commands. The starter has deferred the full run until the repaired commit passes independent verification.

## T8

Make the scanner's budget apply to actual bytes read, including dense streams of small rows. Preserve incremental complete-row offsets, maximum record size, matched-turn and usage evidence, and safe restart behavior. Add a synthetic regression which counts filesystem bytes read and shows the current implementation exceeds the budget. Ownership is `connectors/codex/managed-turn.js`, the machine recovery test and the T8 report. Run the approved machine command and connector export check.
