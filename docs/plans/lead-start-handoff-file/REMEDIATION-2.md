# Remediation 2

Verification attempt 2 on `bc5711e42621d2a4ecf74b8424864eb6dcb994c7`: verifier-3 (Claude) FAIL with one new gap, verifier-4 (Gemini) PASS. The gap of attempt 1 is closed. No rare paths: the new gap needs a slow transcript write and an early end, but its result is silent stuck messages and a usage limit can cause it, so it is fixed.

## Gap (verbatim)

GAP: Spec 5 (restart or import message: "Not read, however the turn ended … shows the existing recovery card"; read state on the hook route) — On Codex's older notify hook, which the installed 0.169.1 uses, an unread restart message over 16 KiB can leave `handoff_hold` set for good. The user gets no card and no reason, and waiting messages stay stuck. It happens when the turn ends before the machine has bound the receipt to a turn.
- **Cause:**
  - `machine/lib/lead-input.js:2026-2053` defers a turn end for a pending receipt only when it is an `initialize` one. A `context` receipt with no turn id matches nothing at `:2068-2080`, so the event goes out without `handoff`.
  - The later receipt lookup marks the receipt accepted and ended, but attaches a completion only for `structured-stop` sessions (`:609`).
  - The hub sweep converts an unread hold on a live lead only if `receipt.completion` exists (`viewer/app/lead-input.js:877`), so it asks again forever.
- **Evidence:** real hub and machine harness from `app-codex-missed-turn-end.test.js`, default 5 s queue sweep, default 1 s submit check. The prompt was recorded 1.3 s after Enter and the turn ended unread at 1.7 s. From 8 s to the end of the 16 s run: `hold: <id>, ended: true, q: ["user"], cards: [], rec: [context, accepted, ended, completion=false]`.
- **Controls:** prompt recorded at once: card appears. Turn ending at 9 s, after a sweep: card appears. Under 16 KiB with the same timing: the waiting message is delivered. File read, same pending receipt: the hold clears.

## Task R2: an ended turn with an unread file always recovers

**Fix.** In `reconcileSessionReceipts` (`viewer/app/lead-input.js`, the `handoff_hold` block), the machine's answer already says the turn is over: treat `receipt.turn_state === 'ended'` like `receipt.completion` when deciding that an unread hold on a live lead must recover. The block already runs only when the lead's turn ended, it is switching, or it is not live. Do not invent a completion, do not change timeouts, and keep the change in the hub unless a test below proves the machine must change too.

**Then prove there is no sibling of this gap.** Table-driven tests with the real machine and hub, reusing the existing harnesses:
- message: gated `initialize`; restart `context` over 16 KiB
- finish route: older notify hook; structured Stop
- timing: the turn ends while the receipt is still pending with no turn id; after it was accepted
- end: normal and unread; read; failed or usage limit and unread

Expected: read opens the gate or clears the hold and the waiting message goes exactly once; everything else shows the recovery card with its reason and sends nothing. One run for a Claude lead with a restart message over 16 KiB, unread, ending while the receipt is pending. Skip a combination only if it cannot occur, and say why. If a combination fails for another reason, fix it if it is inside the files you own and small; otherwise report it.

Keep the new tests quick: drive the sweeps directly instead of waiting for the 5 s timer.

**Owns:** viewer/app/lead-input.js, viewer/test/app-handoff-structured-stop.test.js, viewer/test/app-codex-missed-turn-end.test.js, viewer/test/app-handoff-hold.test.js; machine/lib/lead-input.js and machine/test/lead-input.test.js only if a test proves it is needed.

The gap's own test must fail before the fix; paste that output.

**Validation:**
bash machine/test/run.sh machine/test/lead-input.test.js machine/test/handoff-file.test.js machine/test/lead-delivery-integration.test.js machine/test/codex-stop-completion.test.js machine/test/codex-missed-turn-end.test.js
npm --prefix viewer test -- test/app-handoff-structured-stop.test.js test/app-handoff-hold.test.js test/app-lead-succession-init.test.js test/app-codex-missed-turn-end.test.js test/app-restart-queue.test.js test/app-durable-lead-delivery.test.js test/app-handoff-restart.test.js
