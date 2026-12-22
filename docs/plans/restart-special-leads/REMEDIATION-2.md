# Verification attempt 2 remediation

## Gap

GAP: S5 — A late native `no_effect` receipt can leave a card answer pinned to the stopped lead and block delivery on the replacement. The native producer returns `no_effect`, the hub requests `/finalize`, and the native machine route rejects that operation. The late-receipt fixture supplies the terminal finalization contract, so it misses this case. An in-process probe using the production receipt formatter and hub reconciler left one entry on the old lead, zero on the replacement, and reported `blocksReplacement: true`. Evidence: `machine/lib/native/lead.js:66`, `machine/service.js:8403`, `viewer/app/lead-input.js:976`, `viewer/app/sessions.js:1617`, `viewer/test/app-durable-lead-delivery.test.js:4073`.

## R2. Settle a late native refusal and migrate its card answer once

The native journal makes a refused receipt terminal for that submit ID. Use the old scoped owner, session instance, pane generation and submit ID to prove the refusal. Preserve accepted and pending semantics and the terminal transport contract. Keep the change scoped to the path necessary for S5. Add a regression exercising the actual native receipt contract and showing the late refused card answer can migrate once while a pending or accepted old receipt does not resend it.

Worker boundary: native lead input receipt contract and the tightly scoped machine and integrated durable card delivery fixtures. C1 and the rest of the approved Spec retain their existing behavior. Use the machine and viewer commands in the R2 Implementation Tasks row.
