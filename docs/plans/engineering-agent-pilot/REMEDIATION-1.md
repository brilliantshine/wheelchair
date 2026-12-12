# Verification attempt 1 remediation

Checked commit `d31117f6a8f1a18a7b85ca46e318aee2ea88d027`. Comparison commit `5f5ef6a524c7c559560e5d37ced7a71830df3384`.

## Gaps

GAP: Spec §3, final scoring — A check it pass requires the sub-lead’s rerun, but the ordinary worker submits its committed report before that rerun. The playbook requires the report to contain all three outcomes and leaves the provisional-to-final handoff implicit. It also leaves the sub-lead’s duty to record the final scores in COMPLETION.md implicit. — engineering-pilot.md:54, engineering-pilot.md:62, engineering-pilot.md:70, worker.md:102

GAP: Spec §3, unavailable rerun — The playbook permits acceptance when a rerun is unavailable, but its cleanup rule permits stopping the worker and cleaning up only after the rerun. A complete could not try report can therefore be accepted while ordinary worker cleanup remains blocked. — engineering-pilot.md:46, engineering-pilot.md:62, sub-lead.md:248

GAP: Spec §3, definitive launch refusal — The playbook directs the sub-lead to close after a refused launch. An ordinary first-dispatch tier refusal calls for retrying at Standard or below, so the playbook can close a trial that ordinary recovery would start. — engineering-pilot.md:64, sub-lead.md:276

## Remediation tasks

| Task | Objective and acceptance |
|---|---|
| T2 | Explain the worker's provisional outcomes and the build sub-lead's final scores in COMPLETION.md. Walk worker submission before the build sub-lead rerun. |
| T3 | Preserve scratch evidence through inspection and rerun or a documented inability to use or rerun it, then allow normal cleanup. Walk the unavailable-rerun path. |
| T4 | Close as inconclusive only after definitive refusal or ordinary recovery without a usable report. Walk a tier refusal and a definitive refusal. |

The tasks share one playbook and its guide citations, so dispatch in sequence. Run the protocol-rules test and comparison diff check on each result.
