# Verification 2 remediation

Both independent lanes checked `c2c4af2ddca7d3f2fbb97cc45ffe6d0ed8568930`. Comparison commit `7875a831261fefd03280ca3910ee531ab16d00a8`. Both verdicts were FAIL. The comparison roster with the approved previews was checkpointed.

## Verifier gaps

GAP: [legacy-approval-wording] A saved legacy choice hides “Migration approval is required before the follow-up can start” until the disclosure is expanded. The same pending card keeps the condition visible on the comparison commit. Evidence: `viewer/app/follow-through-consent.js:219–230`, [checked log](/tmp/wc-1000/2748a702f265/wc-scratch-yWfUGp/legacy-required.log), [comparison log](/tmp/wc-1000/2748a702f265/wc-scratch-yWfUGp/legacy-required-base.log).
GAP: [structured-split-repeat-recovery] After a structured split saves its child and the hub restarts before placement, an already-approved repeat returns 409 and a new repeat offer returns 422, both citing unavailable original decision evidence. The original split approval can still recover the same child. The reservation stores the structured question ID, while the repeat recovery path requires an ordinary consent workflow record. Evidence: `viewer/app/cards.js:739`, `viewer/app/follow-through-consent.js:315–320`, [isolated restart log](/tmp/wc-1000/2748a702f265/wc-scratch-yWfUGp/structured-repeat.log).
GAP: [legacy-condition-wording] Exact scope and saved cards ("Preserve conditions that affect the choice in the visible text") — The exact reported wording is fixed. A timing gate written in the middle of a sentence is still hidden in the collapsed disclosure, on pending and answered legacy cards alike. Two examples: "Start from the parent branch after the migration has been approved," and "Open it once the migration has been approved." The new `TIMING_CONDITION` only catches "only after/once/…" or a gate word at the start of a sentence. The hub returns `follow_up_scope.kind: "prose"` with `short: "Open the export thread."`, so the choice button shows only that sentence. This affects only display of old saved cards: no stored approval changes. Say whether you treat it as rare or minor — `viewer/app/follow-through-consent.js:221`, `viewer/app/follow-through-consent.js:228` — `node <scratch>/legacy-condition.cjs` printed `"name":"midsentence-after","phase":"pending",…"scope_kind":"prose","short":"Open the export thread.","disclosure":1,"condition_visible_on_choice":false` (the same for `midsentence-once`, and for both in the answered phase). Log: `/tmp/wc-1000/1835223f4e9b/wc-scratch-WTZYCR/legacy-checked.log`

## Triage and tasks

- R2-1 fixes the surviving legacy wording defect. Both reports describe timing or approval phrases hidden by the same legacy prose projection. The earlier fix handled the original wording, but not wording inside a sentence. Treat those phrases as ambiguous for shortening and leave the original option visible. Own the consent projection and its focused regression cases.
- R2-2 fixes repeat recovery for a structured review approval after the child is durably saved and placement has yet to finish. The reservation's original decision can be a review question press rather than an ordinary consent record. Verify the accepted choice and original frozen scope before reusing the exact reserved IDs. Cover an already approved repeat and a repeat offered after restart, with negative original-evidence checks. Own the recovery helpers, the original-card evidence link, and the focused repeat test.

The remediation worker binding was unavailable while the comparison build was verifying. As in round 1, the GPT sub-lead owns these two in-scope tasks in sequence. The independent recheck remains required before the full run.


## Results

- The two focused pre-fix cases failed for the reported reasons. The final viewer run covered scope, repeat, reservation, r21 and consent. TAP summary: 78 tests, 78 passed, 0 failed, 0 skipped.
- R2-1 keeps the complete original consequence visible when a timing or approval requirement appears in the part that would have been collapsed.
- R2-2 uses the recorded structured split approval for reserved recovery after verifying the original choice and group. The tests cover both a button press and a typed answer, a hub restart, refusal with inconsistent original evidence, and one final child and original stub result.
