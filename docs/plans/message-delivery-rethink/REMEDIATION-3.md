# Verification 3 remediation

Checked revision: `f4cb546130c0e6b547d248cbce06c276b884dd28`. Claude Opus 5.5 passed. GPT-6.2 Sol confirmed the Kimi fixture and the earlier corrections, then reported this separate S1.4/S4 failure.

## Finding

GAP: S1.4 / S4 — The idle backstop skips configured Antigravity runtime compaction. The synthetic turn end carries no context count and clears the hub’s existing count. A late real Stop restores the count but skips the compaction check. With a count and threshold of 100, the isolated probe observed one compaction request for a real Stop alone and zero for `idle` followed by that same Stop. [Synthetic turn end](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-dac98b9e3e0d-verifier-6/viewer/app/sessions.js:2304) · [Context update](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-dac98b9e3e0d-verifier-6/viewer/app/sessions.js:2651) · [Compaction guard](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-dac98b9e3e0d-verifier-6/viewer/app/sessions.js:2764) · [Probe output](/tmp/wc-1000/d7df2eef372a/wc-scratch-ls9ejT/compaction-probe.log)

## Repair and evidence

The machine includes a runtime-compaction adapter's available context count on a ready idle verdict. The hub forwards it into the normal synthetic end and preserves its current count when an idle verdict lacks one. Late Stop context reaches the existing compaction gate while the same turn is still ended. Existing compaction and turn guards prevent a duplicate request and the rest of the late-end guards remain in place.

Before the repair the verifier's probe reproduced zero compaction requests on the idle path. After the repair the same probe requested compaction once on each path. A new machine case checks that actual Antigravity transcript usage reaches the idle event. Three hub cases cover fresh, cached and late context counts, including late Stop after successful compaction. The new machine and hub cases exposed the old behavior. The backstop suite passed 20 machine tests and the combined idle-backstop and compaction run passed 27 viewer tests after the repair.

The sub-lead applied the bounded repair under the standing authorization for small must-fix findings.
