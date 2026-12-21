# Remediation 1

Verification attempt 1 on `30397b741ec5da2f47e8ddb2a97cc82b5fe278b4`: verifier (Claude) FAIL with one gap, verifier-2 (Gemini) PASS. No rare paths.

## Gap (verbatim)

GAP: Check once built #C1 — On Codex 0.172 or later, which reports turn ends by structured Stop, a fresh gated lead that reads its handoff is never reported as `read`. The start-up gate stays closed until the 120 s deadline, then the recovery card appears and waiting messages stay held. **Keep going** takes the same path. This also breaks Spec 5 (read state on the structured Stop route; the gated start opens on `read`) and the idea's "restarting or replacing a lead works".

Reproduced by the sub-lead with the verifier's script: file read, receipt lookup `handoff.state: "read"`, completion without `handoff`, hub gate `pending`; the control without a file opens.

## Task R1: attribute a structured Stop to a handoff receipt that is still pending

**Cause.** `machine/lib/structured-turns.js:106-117` picks the handoff receipt only among `accepted` receipts. When the first Stop arrives the receipt is still `pending` with no turn id, because `connectors/codex/machine.js` `leadInputEvidence` answers `pending` until that Stop binds the transcript. The branch for an accepted receipt with no turn id is unreachable.

**Fix.**
1. In `prepareStructuredCompletion`, for a handoff receipt with no completion that is not yet accepted for this turn, ask the adapter: call `adapter.leadInputEvidence` on COPIES of the session (with `codex_thread_id: evidence.session_id`, `source_transcript: evidence.file`) and of the receipt including its `boundary` (the adapter mutates the boundary). The receipt is this Stop's only when that says accepted with `turn_id === evidence.turn_id`. Then settle its state and put `handoff` on the event. Do not change the receipt's disposition there; the receipt poll does that. A receipt already accepted with this turn id keeps today's path. Remove the unreachable null-turn guess.
2. Where a prepared completion is attached to a receipt later (`machine/lib/lead-input.js`, the `structured-stop` block in `reconcileReceiptLocked`), settle the read state and make sure the saved completion carries `handoff`. Spec 5 says prepared OR attached.
3. Check the hub opens the gate in every order: event first then receipt sweep; receipt sweep with no event; event that lacked `handoff` followed by a receipt completion that has it (the same `delivery_id` may be dropped as a duplicate: if so, the gate must still settle from the receipt). Change the hub only if one of these fails.

**Owns:** machine/lib/structured-turns.js, machine/lib/lead-input.js, machine/test/lead-input.test.js, one new test file viewer/test/app-handoff-structured-stop.test.js, and viewer/app/lead-input.js or succession.js only if step 3 needs it.

**Tests** (each must fail before the fix; paste that output):
- the verifier's scenario as a permanent test in the new viewer test file: real MachineService, real Codex adapter, real hub, fake tmux and transcript. Read → gate `open`, waiting message still queued and released once; not read → `recovering` with `unread` and its card.
- the three orders of step 3.
- a restart message over 16 KiB (hub `handoff_hold`) on a lead whose transcript is already bound, where the Stop arrives while the receipt is still pending.
- a Stop from another turn never settles the handoff receipt.
- the existing C1 test in machine/test/lead-input.test.js, rewritten so it does not hand-build an accepted receipt with a null turn id.

**Validation:**
bash machine/test/run.sh machine/test/lead-input.test.js machine/test/handoff-file.test.js machine/test/lead-delivery-integration.test.js machine/test/codex-stop-completion.test.js machine/test/codex-missed-turn-end.test.js
npm --prefix viewer test -- test/app-handoff-structured-stop.test.js test/app-handoff-hold.test.js test/app-lead-succession-init.test.js test/app-codex-missed-turn-end.test.js test/app-restart-queue.test.js
