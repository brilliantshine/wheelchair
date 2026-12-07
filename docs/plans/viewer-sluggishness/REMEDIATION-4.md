# Verification remediation 4 — Viewer sluggishness

Checked commit `7cd51b32fb0727d382b2c746df180d04ca4f7d48` against `43ff7dd6a0daf6193ac13072a083ce24caee880d`.

## Verifier finding

- GAP: Spec 3 optimistic Send now — Two identical queued messages with distinct IDs and timestamps share one optimistic bubble when both requests start before either reply. Both POSTs succeed and both messages reach the machine, but Chromium and Firefox show one sent bubble while the transcript is pending. Both browsers show two on comparison commit `43ff7dd6a0daf6193ac13072a083ce24caee880d`. The text fallback reuses the first request’s pending entry at `viewer/pages/thread.js:1822–1830`. — [Candidate log](/tmp/wc-1000/50951f58fa08/wc-scratch-aXTdrI/wire.log), [comparison log](/tmp/wc-1000/50951f58fa08/wc-scratch-aXTdrI/wire-comparison.log)

## Remediation task

| Task | Ownership | Deliverable | Validation |
|---|---|---|---|
| R9 | Thread browser and focused tests | Keep overlapping identical sends distinct by queue identity and reconcile them in occurrence order | Approved browser pair, existing Send now and real-HTTP concurrent sends |
