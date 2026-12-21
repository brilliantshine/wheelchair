# Remediation 3

Verification attempt 3 on `9011fb032f75acdd7f84f8a6b164878ecf05a771`: verifier-5 (Claude) FAIL with gap B, verifier-6 (Gemini) FAIL with gap A. The gaps of attempts 1 and 2 are closed. No rare paths: A breaks an explicit Check Once Built outcome; B needs the user to type within seconds of a large restart, but the result is silent stuck messages, and its reporter was unsure, so it is fixed.

## Gap A (verbatim)

GAP: Check once built #C3 — On an account switch that ends an unread handoff without a completion, the recovery card appears and `init_gate` becomes `recovering`, but the new pane's `ready` event still queues an automatic resume (`[wc:context switch] ... Carry on from where you stopped.`) on both the ordinary and protected switch paths. The `downgrade_evidence` `needs_carry_on` path also lacks a closed-gate check. — `viewer/app/sessions.js:3954` enqueues `CARRY_ON` gated only on `!releaseCompletedLimit`, not `!succession.gateClosed(target)`; `viewer/app/sessions.js:3923` passes `suppressCarryOn: releaseCompletedLimit` to `leadRecovery.reconcileReady` without checking `succession.gateClosed(target)` (`viewer/app/lead-recovery.js:528,594-597`); `viewer/app/sessions.js:3777` likewise enqueues `CARRY_ON` when `target.last_switch?.needs_carry_on` is set. The existing test `app-handoff-hold.test.js` passed only because it checks `entry.text === 'Continue.'` rather than `CARRY_ON`, `continuationText`, or an empty queue.

## Task R3: no automatic resume while the start-up gate is closed

**Fix.** None of the three places queues a resume while `succession.gateClosed(target)`:
- `viewer/app/sessions.js:3954` and `:3943` (do not set `needs_carry_on` either);
- `viewer/app/sessions.js:3775-3777`: still delete `needs_carry_on`, but do not enqueue;
- `viewer/app/lead-recovery.js`, where `suppressCarryOn` is computed (~528), so that every caller is covered, not only the ready event.
Check with grep that no other place queues `CARRY_ON` or `continuationText`. An ordinary switch with an open gate or no gate behaves as before.

**Tests** in `viewer/test/app-handoff-hold.test.js`: make C3 assert that nothing with `source: 'app'` is queued and the recovery card exists, for the ordinary switch, the protected switch and the `needs_carry_on` path; plus a control where the file was read and the resume is still queued. The C3 cases must fail before the fix; paste that output.

**Owns:** viewer/app/sessions.js (only those lines), viewer/app/lead-recovery.js, viewer/test/app-handoff-hold.test.js.

**Validation:**
npm --prefix viewer test -- test/app-handoff-hold.test.js test/app-lead-recovery.test.js test/app-lead-succession-init.test.js test/app-restart-queue.test.js test/app-hub.test.js
(if app-lead-recovery.test.js does not exist, run the viewer tests that `grep -l "continuationText\|Carry on from" viewer/test/*.js` lists.)

## Gap B (verbatim, shortened to its cause)

GAP: Spec 5 (restart or import message: "Not read, however the turn ended … shows the existing recovery card") — If the user takes over a pending restart message over 16 KiB by typing in the lead's terminal, `handoff_hold` can stay set for good. The user gets no card and no reason, and waiting messages stay stuck.
- When: the machine has pasted the pointer, but the receipt is still `pending` or `buffered`, and the user types in the app's lead terminal. It sticks if the user clears the draft, so no turn runs. It also sticks if the turn runs on the older Codex hook and ends unread.
- Machine: `transferForManualLocked` marks the receipt `terminal_transferred` (`machine/lib/lead-input.js:2305-2318`). It is never reconciled again (`:531`) and never matched to a turn end (`:2075`, `:2078`), so it never gets a completion or `turn_state: ended`.
- Hub: the entry moves out of the queue (`viewer/app/lead-input.js:964-968`, `viewer/app/sessions.js:1997-2000`, `viewer/app/typing-transfers.js` `hold()`), but `lead.handoff_hold` is not cleared or converted. The sweep recovers a live lead only with a completion or an ended turn (`viewer/app/lead-input.js:876`).

## Task R4: the hold never outlives its message

This is the third gap of one kind (attempts 1 and 2 were the others): something the hold waits for never comes. Fix the class, not only this case.

**First** list every way the held entry can leave the queue or its receipt can stop making progress: accepted with or without a completion, terminal takeover (draft cleared; user presses Enter), entry removed or edited by the user, confirmed unsent, refused, receipt absent on the machine (the lookup says `absent`), lookup failing for good, pane lost, switch, restart, archive. Put the table in your report with, for each, what settles the hold today and its `file:line`.

**Then** make one rule in `reconcileSessionReceipts` (`viewer/app/lead-input.js`, the `handoff_hold` block) cover those that nothing settles: once the lead is idle and the held message can make no further progress, `read` clears the hold and anything else recovers with its reason. A transferred receipt counts as that, and so does an absent one. A temporary failure of the lookup keeps waiting, as today.

Take care with the takeover:
- while the user holds the terminal, nothing is decided (the `typing-transfers` guard at the top already does this);
- if the user pressed Enter and the lead is working, wait for that turn; if the lead reads the file in it, the hold clears and no card appears. If the machine refuses the read in that state, say so in the report, and make it accept it only if the check that refuses is about the takeover and not about identity, digest or pane.

Prefer one condition in the hub over new state. Change `machine/lib/lead-input.js` only if a test proves the hub cannot know.

**Tests** in `viewer/test/app-handoff-structured-stop.test.js` with the real machine and hub (its `setup`, `hubRun` and `takeEvents` are there to reuse): takeover with the draft cleared; takeover with Enter and unread; takeover with Enter and read; receipt absent; a small restart without a file as the control. Every case ends with the card or with the waiting message free, never both and never neither. The takeover cases must fail before the fix; paste that output. The verifier's script is /tmp/wc-1000/1e8508b4cc4a/claude-tmp/claude-1000/s/678881299163/scratchpad/real-typing.test.js (it uses the real typing calls).

**Do every test listed.** If one cannot be done, stop and report instead of leaving it out.

**Owns:** viewer/app/lead-input.js, viewer/app/typing-transfers.js, viewer/test/app-handoff-structured-stop.test.js; machine/lib/lead-input.js and machine/service.js (handoff read route only) and machine/test/lead-input.test.js only if proven needed. Another worker is changing viewer/app/sessions.js, viewer/app/lead-recovery.js and viewer/test/app-handoff-hold.test.js: do not touch those; if you need a change there, message the sub-lead.

**Validation:**
bash machine/test/run.sh machine/test/lead-input.test.js machine/test/handoff-file.test.js machine/test/lead-delivery-integration.test.js machine/test/codex-stop-completion.test.js machine/test/codex-missed-turn-end.test.js
npm --prefix viewer test -- test/app-handoff-structured-stop.test.js test/app-handoff-hold.test.js test/app-lead-succession-init.test.js test/app-codex-missed-turn-end.test.js test/app-restart-queue.test.js test/app-durable-lead-delivery.test.js test/app-handoff-restart.test.js
plus every viewer/test file that names typing-transfers or terminal_transferred.
