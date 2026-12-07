# Verification remediation 5 — Viewer sluggishness

Checked commit `df4ced24479d7c54d2211810ab3bb1841dcab7dc` against `43ff7dd6a0daf6193ac13072a083ce24caee880d`.

## Verifier finding

- GAP: Spec 3 optimistic Send now — When two equal-text, distinct-ID sends overlap, an earlier rejected send can consume the later successful send’s transcript entry while the rejection reply is delayed. Chromium and Firefox each showed one transcript bubble, one duplicate `sent` bubble, and one queued bubble after both replies. Both browsers showed one transcript bubble and one queued bubble on comparison commit `43ff7dd6a0daf6193ac13072a083ce24caee880d`. — [Pending reconciliation](viewer/pages/thread.js:1477), [candidate log](/tmp/wc-1000/8c5788fc7c22/wc-scratch-ffnmCL/wire-mixed.log), [comparison log](/tmp/wc-1000/8c5788fc7c22/wc-scratch-ffnmCL/wire-mixed-comparison.log).

## Remediation task

| Task | Ownership | Deliverable | Validation |
|---|---|---|---|
| R10 | Thread browser and focused Send now tests | Associate transcript occurrences with confirmed outcomes when equal-text Send now requests overlap | Controlled real-HTTP mixed outcomes, prior real-HTTP ordering probes, existing focused Send now spec and approved browser pair |

## Source references after reconciliation

R10 moved 52 Guide anchors. R11 remaps the affected references against the final browser commit, checks the grouped queue, seen and draft-recovery citations and runs the name guard.
