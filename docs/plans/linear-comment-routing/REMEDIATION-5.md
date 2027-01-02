# Remediation 5

> GAP: Current thread eligibility — The router treats a prior-round issue link as current. A scrubbed fixture gave a round-two lead an offer for a round-one issue, returned HTTP 200 for both the scoped read and reply, and recorded one `CreateComment` in fake Linear. Scope selection and the send guard check the issue ID but omit the link’s round. [Reproduction log](/tmp/wc-1000/41b5690fe23c/wc-scratch-H0AOBT/current-round.log)

## T13 — Enforce the current round on linked comment routes

All earlier findings and both Check Once Built rows passed. Share one current issue-link check through route selection, private delivery, scoped read and handoff, and send authority. Keep the existing board convention for a round-one link without a round field. Run the current-round verifier fixture and prove that moving to a later round invalidates an offer and queued reply, while a current link in that later round still routes. Use scrubbed fixtures only. The sub-lead owns the repair because the worker provider's previous launches remained delayed until January 4.

**Cause.** The router checks the issue ID and thread lifecycle but omits the link's recorded round. Thread snapshots expose the current round, and board link writes already record it.
