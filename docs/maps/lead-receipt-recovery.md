# Map: lead receipt pending and recovery

Checked against: `5f5ef6a524c7c559560e5d37ced7a71830df3384` (origin/main and HEAD, 2026-12-11).
Files covered: `viewer/app/lead-input.js`, `viewer/app/sessions.js`, `viewer/app/delivery-checks.js`, `viewer/app/quiet.js`, `viewer/app/threads.js`, `viewer/app/cards.js`, `viewer/app/succession.js`, `viewer/app/live-restart.js`, `viewer/app/planning.js`, `machine/lib/lead-input.js`, `machine/service.js` (idle sampling only), `connectors/claude/machine.js` (evidence only). Not covered: Codex, Antigravity and Kimi evidence readers, `machine/lib/lead-terminal.js`, browser rendering. Supersedes nothing: `message-delivery-runtime.md` was checked at an older commit and is stale where these files changed; this map is narrower.

```text
queue head -> canDeliver gate -> machine submit (paste + Enter, 1 s evidence poll)
                                      |
        accepted / queued / buffered / unsent / no_effect -> hub settles or retains
                                      | evidence_pending
        receipt stays "pending" on the machine; entry stays pinned in the hub queue
                                      |
        hub tick (5 s) asks the machine receipt -> machine re-reads evidence -> still pending
```

## Flow

1. An entry in `session.queue` passes `canDeliver` (`viewer/app/sessions.js:1327`) and `deliverEnrolled` (`:1442`) assigns a `submit_id` and posts to the machine's lead-input submit route (`:1500`, `:1578`).
2. Under the session and hook locks the machine records a receipt (`pending`, `paste_possible`), pastes, presses Enter (`enter_attempted`), then polls the adapter's `leadInputEvidence` for `submitVerifyTimeoutMs` (default 1 s). A match gives `accepted` or `queued`; a clear no-effect gives `buffered`; no verdict leaves `pending` with reason `evidence_pending` (`machine/lib/lead-input.js:858`, `:961-1015`). A repeat submit with the same id returns the existing receipt and never pastes again (`:496-508`).
3. The hub reads the answer. `pending` has no branch of its own: it saves `delivery_error`, returns false and leaves `submit_id` and `_lead_input` on the entry (`viewer/app/sessions.js:1695-1699`).
4. The retry tick (`retryQueues`, `viewer/app/sessions.js:3807`) reaches `reconcileSessionReceipts` through `reconcileLeadThread` (`:3610`). It GETs the receipt; the machine re-runs `leadInputEvidence` on every GET (`machine/lib/lead-input.js:1034-1064`, `:223-240`). For `pending` the hub sets `unresolved` and `break`s (`viewer/app/lead-input.js:1017-1024`). Nothing ages a pending receipt out.
5. While it is unresolved: `hasUnresolvedEntryReceipt` is true (`viewer/app/lead-input.js:91`), so the idle verdict from the backstop never ends the turn (`viewer/app/delivery-checks.js:36`), `canDeliver` blocks the head, quiet detection needs an empty queue and `turn_ended` (`viewer/app/quiet.js:9`) so never fires, and `hasUnresolvedOtherLead` holds other sessions (below).
6. The only machine routes out of `pending` are evidence (accepted, queued, confirmed unsent only if Enter was never attempted, `machine/lib/lead-input.js:259`) and finalize. Finalize on `pending` releases only when Enter was never attempted and no paste happened (`:1152-1160`); with `enter_attempted` it returns `pending` unchanged. `finalizeOnStop` skips `pending` (`:1554-1578`). The idle backstop's implicit completion only touches `accepted` receipts (`machine/service.js:2994-3016`).

## Things that matter

- **Pending with Enter attempted has no exit** except a matching transcript row. That is both the incident and the "prompt ate it" case: the machine cannot tell them apart without an extra decision.
- **Dismissal is not durable.** `threads.dismiss` resolves a system needs card with `resolved_by: 'user'` and nothing else (`viewer/app/threads.js:1330-1337`, `viewer/app/cards.js:114`). There is no per-dismissal field or result.
- **Reservation is cleared in two places** that can race: ordinary reconciliation consumes `unsent` / `absent` / non-permanent `no_effect` via finalize and `clearEntryReservation` (`viewer/app/lead-input.js:925-946`, `:993-997`), and the 409 "finalized unsent" path on submit (`viewer/app/sessions.js:1591`). A lost finalize response is retried by the next tick with the same id, which is safe because the machine fences an absent id as permanently unsent (`machine/lib/lead-input.js:1088-1106`) and a resubmit of a fenced id gets 409 (`:496`).
- **Identity checks** that stale generations rely on: finalize and submit both reject a mismatched `pane_generation` or `session_instance` with 409 (`machine/lib/lead-input.js:1073-1078`, `:519-521`); the idle verdict is dropped as stale on a different generation or a newer turn (`viewer/app/delivery-checks.js:11-14`).

## hasUnresolvedOtherLead

`hasUnresolvedOtherLead(thread, name)` is true when any lead session other than `name` has an inherited permission hold, an unresolved session receipt (`pending_submit_reconcile`, `active_submit_id`, or a queue entry with a receipt) or an unsettled completion hold (`viewer/app/lead-input.js:170-177`). Callers:

- `canDeliver`, for **every** target, leads or not (`viewer/app/sessions.js:1358`). A non-lead's own name is never a lead, so every lead counts as "other". A pinned current lead therefore also stops delivery to sub-leads, workers and other non-leads in the thread. I found no test or doc that says this is intended; the original commit is 2feea6df3 and I did not read its reasoning.
- Succession and restart protection: refreshing restart context (`viewer/app/sessions.js:1217`), follow-through transfer to the replacement (`:3653`, `viewer/app/succession.js:594`), live restart readiness (`viewer/app/live-restart.js:115`), `inheritanceSettled` in planning (`viewer/app/planning.js:738-754`). These need the check to stay true for a predecessor lead that may still be delivering or answering, so a successor never gets the same message. Test: `machine/test/lead-input.test.js:1235-1280`.

Any narrowing for non-lead queues must keep the check for lead targets and for the succession callers above, or a handoff can send to two leads.

## Incident: receipt cbd64feb, thread dac98b9e3e0d, 2026-12-11

Evidence read: the machine's saved receipt metadata and the lead's transcript, read-only, structure and lengths only. No transcript text is recorded here. The hub thread is archived and its queue empty, so the hub's own state at the time is not recoverable.

**Confirmed root cause.** The receipt was created 02:03:01.691Z and stayed `pending`, reason `evidence_pending`, boundary valid. The transcript had a human user row at 02:03:01.938Z, after the boundary, same session id, same file identity. The Claude matcher requires exact equality after normalization (`connectors/claude/machine.js:107-115`); normalization only strips `<pasted_content>` tags and trims (`:73-77`), which is the "wrapped" part and is already handled. The message contained 6 tab characters and Claude's transcript row has each expanded to 4 spaces. That is the only difference: tabs to 4 spaces gives an exact match, collapsing whitespace gives a match.

Reproduced by running the current `leadInputEvidence` against the saved receipt: as stored, `pending`; with tabs replaced by 4 spaces, `accepted`, turn ended, offset after the boundary. So claimed offsets and turn links were not the cause here, and the boundary and session checks passed.

**Not tested** (hypotheses only): other whitespace or character changes the Claude transcript might make (trailing spaces, CRLF, unusual Unicode); whether Codex, Antigravity and Kimi matchers have the same strictness (Antigravity `connectors/agy/machine.js:140-152`, Kimi `:164`); multiple matching human rows (two or more matching unclaimed rows stay `pending` unless the receipt is a Send now with a linked steer row, `connectors/claude/machine.js:735-746`).

## Interactions to design around

- **Locks.** Submit, receipt GET, finalize and consult each take the session lock then the hook lock (`machine/lib/lead-input.js:353`, `:1036`, `:1071`). Hub work for a thread runs under `withCoordinatedThread`. A finalize decided from a hub read can be stale by the time it runs; the machine re-runs evidence under its lock, so the decision must be made there.
- **Lost responses.** Submit: the hub keeps `submit_id` and `possible_dispatch` and retries the same id (`viewer/app/sessions.js:1500-1580`). Finalize: thrown error leaves the entry unresolved for the next tick (`viewer/app/lead-input.js:928-931`). A lost reply that already applied `unsent` is found as `unsent` by the next lookup (`:993`). A recovery that clears a reservation must record its outcome in the same save, otherwise ordinary reconciliation can consume it first (this was the open concern in rounds 5-6).
- **One resend only.** A resend must use a new id, and only after the old id is fenced `unsent` and permanent; a fenced id gets 409 on resubmit (`machine/lib/lead-input.js:496`). The machine's evidence upgrade only moves `pending|buffered|queued` forward, so a late transcript match on an already-`unsent` receipt is ignored (`:228`). That is the duplicate risk: if the message in fact started and the receipt was then finalized unsent, a resend delivers it twice. The finalize decision therefore has to re-read the transcript and the composer under the machine's locks at the moment it fences the id, not rely on an earlier hub read. Not proven by any test I read.
- **Idle verdicts and screen gate.** The machine samples activity per ready session; blocked reasons `prompt`, `draft`, `unknown` become `idle-blocked` (`machine/service.js:3021`). The hub posts a `prompt_stuck` card and sets `prompt_hold` only when the queue has entries (`viewer/app/delivery-checks.js:15-26`). That path never looks at receipt state, except for card wording at line 21. A recovery card for a pending receipt does not exist yet.
- **Stale pane generation.** Verdicts carry `pane_generation` and are dropped if it differs (`viewer/app/delivery-checks.js:11`). Receipts carry it and submit and finalize reject mismatches; a lead restart changes the generation, and the old receipt is then reached only through the original session record (restart queues, `viewer/app/sessions.js:1195-1215`).
- **Quiet and queue.** Quiet reports are for non-lead roles only (`viewer/app/quiet.js:4-9`); a lead has no quiet verdict, so the user sees nothing for a pinned lead.

## Test entry points

- Machine receipt and evidence: `bash machine/test/run.sh machine/test/lead-input.test.js`, `machine/test/lead-delivery-integration.test.js`, `machine/test/lead-send-now-evidence.test.js`, `machine/test/idle-backstop.test.js`.
- Hub: `npm --prefix viewer test -- test/app-lead-receipt-limits.test.js`, `test/app-durable-lead-delivery.test.js`, `test/app-durable-delivery-admission.test.js`, `test/app-idle-backstop.test.js`, `test/app-lead-succession.test.js`, `test/app-lead-succession-routing.test.js`, `test/app-quiet.test.js`.
- A Claude whitespace fixture belongs beside the existing `leadInputEvidence` cases in `machine/test/lead-input.test.js` and `machine/test/lead-send-now-evidence.test.js`.
- Not run: I ran none of these.

Not checked: Codex, Antigravity and Kimi receipt paths, `lead-terminal.js` draft ownership and composer reads, the `buffered` Enter-only retry in detail, Archive and handoff interaction with pending receipts, browser rendering of needs cards.
