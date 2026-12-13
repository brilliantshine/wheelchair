# MAP: lead message recovery

Checked against `5f5ef6a524c7c559560e5d37ced7a71830df3384` (origin/main and HEAD). Detail and line pointers: `docs/maps/lead-receipt-recovery.md`. The idle backstop (PR #366) is in HEAD. Old plan reviewed: `docs/plans/message-delivery-rethink/PLAN.md` rounds 4-6 and S1.5 (`git show b9853fa86:...`).

```text
queue head -> canDeliver -> machine submit (paste, Enter, 1 s evidence poll)
   -> evidence_pending -> receipt "pending", entry pinned
   -> hub tick 5 s -> machine re-reads transcript -> still pending (no exit)
   -> idle verdict ignored, quiet silent, other sessions held by hasUnresolvedOtherLead
```

## What happens now

A queued message to an enrolled lead gets a machine receipt. If the transcript match is not seen within about 1 s the receipt is `pending`. The hub re-checks it every 5 s and leaves the head entry pinned for as long as it is pending (`viewer/app/lead-input.js:1017`). Nothing releases a pending receipt whose Enter was attempted: finalize refuses (`machine/lib/lead-input.js:1152-1160`), the idle backstop only completes accepted receipts (`machine/service.js:2994`), and stop-finalize skips it (`:1554`).

## The incident (confirmed)

Receipt cbd64feb, 2026-12-11 02:03:01Z. The transcript row did arrive 0.25 s later. The Claude matcher compares text with exact equality after stripping `<pasted_content>` tags (`connectors/claude/machine.js:73`, `:107`). The message had 6 tab characters; the transcript row has each as 4 spaces. Running today's matcher on the saved receipt and transcript gives `pending`; with tabs set to 4 spaces it gives `accepted`, ended. Boundary, session id, file identity, claimed offsets and turn links were all fine. So this incident is a matcher bug, not a swallowed message. Other whitespace changes and other providers' matchers are untested.

## Two separate problems

1. **Matcher strictness (the incident).** Fix is in the Claude evidence matcher; a fixture with tabs belongs in `machine/test/lead-input.test.js`.
2. **No recovery for a truly eaten message.** A prompt swallowing the message gives the same pinned `pending` receipt, with no card, no timeout and no safe release. Nothing in HEAD implements the old S1.5 card, dismissal or finalize (`unstarted_receipts`, `not_taking_messages` appear nowhere in code). The two old open concerns are real in HEAD: dismissal records only `resolved_by: 'user'` (`viewer/app/threads.js:1330`, `viewer/app/cards.js:114`) with no durable per-dismissal outcome, and ordinary reconciliation can clear a reservation by finalize or unsent before any recovery path (`viewer/app/lead-input.js:925-946`, `:993`; `viewer/app/sessions.js:1591`).

## Other sessions and succession

`hasUnresolvedOtherLead` is called by `canDeliver` for every target (`viewer/app/sessions.js:1358`), so a pinned lead also stalls sub-leads, workers and other non-lead queues in the thread. I found nothing saying that is intended. It must stay for lead targets and for restart context, follow-through transfer, live restart, planning and `inheritanceSettled` (`sessions.js:1217`, `:3653`, `succession.js:594`, `live-restart.js:115`, `planning.js:748`), which stop a successor and predecessor both delivering. Narrowing for non-leads only is the safe cut; the idea's "other agents keep getting messages" maps to this one call.

## What a recovery design must handle

- Decide release under the machine's session and hook locks, re-reading transcript and composer then (`machine/lib/lead-input.js:1036`, `:1071`). A hub-side read can be stale.
- Make the resend use a new id only after the old id is fenced unsent. A late match on a fenced id is ignored (`:228`), so a wrongly fenced receipt plus a resend delivers twice.
- Record the dismissal's outcome durably with the same save that applies it, so a lost response, a retry or ordinary reconciliation cannot spend it twice or release without it.
- Stale pane generation or session instance gives 409 on submit and finalize (`:519`, `:1073`) and drops idle verdicts (`viewer/app/delivery-checks.js:11`); a recovery card tied to an old generation has to close itself.
- Quiet verdicts cover non-leads only (`viewer/app/quiet.js:4-9`), so a lead needs its own visible signal. Idle-blocked cards need queue entries and ignore receipts (`delivery-checks.js:15-26`).

## Test entry points

Machine: `bash machine/test/run.sh machine/test/lead-input.test.js` (also `lead-delivery-integration`, `lead-send-now-evidence`, `idle-backstop`). Hub: `npm --prefix viewer test -- test/app-lead-receipt-limits.test.js` (also `app-durable-lead-delivery`, `app-durable-delivery-admission`, `app-idle-backstop`, `app-lead-succession`, `app-lead-succession-routing`, `app-quiet`). Succession protection case: `machine/test/lead-input.test.js:1235`.

## Not checked

Codex, Antigravity and Kimi receipt paths; `lead-terminal.js` and composer reads; the buffered Enter-only retry; Archive and handoff with pending receipts; browser rendering; the hub's own state at the incident (thread is archived). I ran no repo tests. Incident evidence was read from the machine's saved receipt metadata and the transcript structure only; no message text is in these files. The session relay timeout and prompt auto-answering are out of scope.
