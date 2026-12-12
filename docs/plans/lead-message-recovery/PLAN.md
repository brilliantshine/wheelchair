---
slug: lead-message-recovery
status: ready-for-review
created: 2026-12-11
---

# Recover a lead message a prompt ate

**Idea.** [IDEA.md](IDEA.md). The delivery path and replay evidence are in [MAP.md](MAP.md).

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Thorough scope, as confirmed in IDEA.md. | Cover the Claude incident, the stall across agents and safe recovery together. | user |
| 2 | Narrow the cross-lead receipt gate for ordinary non-lead delivery and retain the succession safeguards. | Other agents need to receive work while the lead's receipt settles. | defaulted |
| 3 | Dismissal authorizes one fresh check. | A quiet pane can belong to a message that already ran. | defaulted |
| 4 | Prevent and recover safely. Detect the Codex model picker before sending and allow a recovery send only with durable proof that Wheelchair withheld Enter. | Current terminal input cannot link a possible Enter to the provider's modal handler. | idea-change |
| 5 | When paste may have occurred, use only an exact owned-draft continuation with the original receipt. For an attempt with zero pane input, use ordinary queue admission. | This avoids repasting over a delayed or altered draft and avoids a new receipt for the same buffered draft. | defaulted |
| 6 | Keep existing first-Enter support for long messages with an opaque paste indicator when the composer is genuinely identified. Require the full draft for recovery. | A recovery action must prove ownership, and the known modal can be checked independently. | defaulted |

## Spec

### 1. Resolve the observed Claude receipt

In `connectors/claude/machine.js`, retain normalized exact comparison and also accept the exact normalized text obtained by expanding each expected tab to four ASCII spaces. Keep digest-only fallback behavior and the existing scope, row provenance, distinct-candidate, claimed-offset, linked steer and inline proof. For any selection with competing otherwise eligible rows, exact and expanded candidates enter the same ambiguity check. Apply the change to transcript receipt matching. Composer ownership still requires its existing exact text check. A match settles through ordinary positive reconciliation with zero new input. Keep the queued and inline Claude paths from #364.

### 2. Keep non-lead queues moving

In ordinary `canDeliver`, apply `hasUnresolvedOtherLead` only to lead targets. Preserve its use for lead delivery including Send now, the foreign head guard, restart, succession, inheritance, follow-through, planning and handoff. Keep every other ordinary per-target gate. While the lead's receipt remains pending, unrelated non-lead queue entries continue using their normal admission and timing.

### 3. Recognize the Codex model picker before input

Teach the Codex connector to recognize the running rate-limit `Keep current model` picker as a modal using the bounded panel and its title and choices, including maintained wrapped forms. Add an upstream-derived synthetic fixture at the existing connector test boundary, including alternate selected rows and mere mention in scrollback. Report modal and unfocused composer consistently to the idle monitor and the enrolled lead input path. The cursor marker alone is shared with a composer and cannot establish focus. Keep other CLI overlays, valid empty composers and genuine long-paste indicators working.

Ordinary and Send now enrolled Codex sends share the gate before paste and immediately before Enter, recapturing after any awaited turn check. Honor the exact active turn binding on initial Send now, the existing switch, compaction and permission holds, and the final synchronous machine Archive fence. The gate sends no key to answer a prompt. If it refuses before any possible pane input, keep the queue position and let ordinary delivery resume after the prompt clears. If paste may have occurred but the final gate refused before issuing Enter, persist a distinct recovery-owned marker with the original receipt and pane binding. Require the normal exact full-draft retry gates for subsequent input. A lost response, interrupted write-ahead Enter intent, or failed tmux call after an Enter dispatch is possible Enter and cannot create that marker. Reuse existing journal and owned-draft fields where they carry this exact provenance. Recovery does not strengthen a legacy generic buffered flag into withheld-Enter proof.

### 4. Show and dismiss a card for the exact unresolved lead receipt

Use the existing idle backstop and system needs card rendering. On a fresh idle or idle-blocked verdict for the active, ready, live enrolled lead, the machine can report the exact unresolved ordinary or Send now receipt, either possible Enter or positively withheld Enter. Bind the candidate to the original receipt and pane generation, session incarnation, account and machine. Require the sample to follow dispatch and the latest hub turn boundary. Exclude initialization, consultation and unenrolled input. Stale, missing, already terminal and replaced receipts do not create a card. Positive ordinary evidence can settle at any time. A live quiet lead with a verified owned draft may report the candidate on idle-blocked.

Persist the ownership privately and show one open delivery card per session. Reuse the existing prompt, draft or unclear-screen advice where relevant. The receipt card says dismissal checks whether the lead received the message and may finish sending a draft when the app can prove Enter was held. Dismissing a separate queue-held prompt card does not authorize checking or retrying a receipt. An existing queue-held card has priority until it closes, and its hold continues through dismissal until a fresh idle clears it. A normal idle can clear that hold but cannot dismiss the receipt card. Show recent positive evidence as “Picked up” or “Queued in the lead.” Show a completed check with inconclusive evidence as “Still waiting for confirmation.” A current later verdict can offer a fresh check, at the normal cadence. While a check is outstanding, keep exactly one check for the receipt. Dismissal of a receipt card sends no message to the lead.

### 5. Check once, retry an owned draft once

Use versioned machine recovery support distinct from ordinary finalize. Under the hub thread guard, record the user dismissal and exact private check binding before transport. Only the user's dismissal of the current receipt-owned card can create it. Repeated browser delivery must create at most one check. Use the existing queue work index for pending and eligible authorized work. Transport errors replay the same operation. Closed, retired or unsupported sessions deny new authorization.

Under the machine session and hook locks, check the exact receipt, current pane and ownership. Journal one result keyed to dismissal, including a no-change result, before responding. An exact replay returns that result even if later evidence would differ. In one session-state replacement, persist the result and any authorization. On save failure, either discard staged changes or finish that exact save before any caller can act on the staged state. Recover is a check and sends no keys.

- **Delivery or provider queueing proven.** Retain the receipt or completion evidence and let the standard positive reconciliation path settle it with no input. Honor queued ownership and attributable late completions.
- **Enter may have occurred.** Return no change if evidence stays inconclusive. Keep the receipt pending and rechecking. An empty screen, elapsed time, focus change or absence of a transcript row supplies no resend authority.
- **Enter durably withheld after possible paste.** Authorize exactly one Enter-only continuation with the same receipt when the original physical pane and input ownership are current, a fresh trusted composer read proves the full byte-for-byte owned draft, and there is no conflicting evidence, unknown completion, modal or hold. A changed, empty, collapsed or unreadable draft cannot be retried or repasted through this path. Leave it held for ordinary evidence, proven-no-input settlement or existing stop and closed-thread handling.
- **Other observations.** Return no change. A cleared screen after a recognized prompt allows normal delivery only when no pane input was attempted or normal evidence already established a safe unsent state.

On the hub, consume the exact result and record any continuation in one fresh thread save under the existing thread/Archive admission. Keep the original queue entry and submit ID until ordinary settlement. Generic buffered retry must not pick up a recovery-owned draft before authorization. Ordinary reconciliation must not clear the reservation, migrate or send that draft around a pending or granted recovery action. If positive evidence arrives on either path, it wins and retires the action. Use existing idempotent completion handling and retain custody when acceptance is known but completion is pending. A lost response or upgraded hub restarts the same durable check, and an ordinary lookup cannot authorize a submission.

Dispatch the continuation as an exact versioned use of the original receipt at its original position. Reuse the existing Enter-only path and normal readiness/holds, with fresh owned-draft, original physical pane, identity, boundary and permission checks under the receipt locks. Revalidate after awaited turn checks before Enter. Treat a held Send now entry as ordinary for this recovery, with its original queue position; do not steer a later turn. A current same-pane ready/idle observation and settled eligible ledger are needed before retry. A draft-only idle-blocked observation can be used only with the exact owned draft and separately verified ended/ready state. No synthetic turn end for unresolved Enter or ambiguous completion. An interim failed check before Enter stays in place. If the authorized draft becomes invalid, retire the authorization, type nothing and expose the current held state. Persist one possible-Enter claim before sending. Replay after a possible Enter is evidence-only, across crashes and retries. A repeat card may recheck but can never authorize another Enter once this claim spent the retry. Keep that fact through late evidence and ordinary reconciliation.

For the check and any recovery submit use the short confirmed-Archive admission guard around dispatch, with remote waits outside the guard. Once Archive wins admission, no new dispatch starts. An already admitted call is in flight and contributes scoped evidence only after Archive commits. The machine's existing local Archive fence and the final same-turn guard prevent input after that fence is installed. Reopen does not revive a check or authorization. Preserve existing handoff and successor fencing and exact evidence custody. When the original pane retires, no authorization travels to its replacement. Old hubs and machines keep ordinary receipt behavior and cannot invoke a recovery action through fallback or an ignored field. If a participant loses support mid-operation, keep the exact reservation pending until compatible reconciliation. Keep recovery proof and linkage out of public cards, chat and session projections.

### 6. Contracts, guide and focused validation

Update the machine and hub API docs where their recovery and card contracts change, and the existing system needs card rules for the distinction between prompt dismissal and receipt dismissal. Update the guide's Threads entry and guide index for the model picker, what the card checks, why uncertain Enter stays pending, and the Archive cutoff. Repair affected source references under CONTRIBUTING.md. Existing card styling is sufficient. Automatic prompt answers, non-lead delivery confirmation, relay timeout and retry after uncertain Enter are outside this plan.

- `bash machine/test/run.sh machine/test/codex-lead-recovery.test.js machine/test/lead-input.test.js machine/test/lead-terminal.test.js machine/test/lead-delivery-integration.test.js machine/test/lead-send-now-evidence.test.js machine/test/idle-backstop.test.js machine/test/name-guard.test.js`. Test scoped Claude expansion and ambiguity, upstream-derived picker at ordinary and Send now gates, no keys to the visible prompt, valid composer behavior, exact draft vs changed/opaque/foreign draft, delayed evidence, replay of no change, save failure, one Enter across lost response or restart, and Archive and pane identity guards.
- `npm --prefix viewer test -- test/app-durable-lead-delivery.test.js test/app-durable-delivery-admission.test.js test/app-lead-receipt-limits.test.js test/app-idle-backstop.test.js test/app-lead-succession.test.js test/app-lead-succession-routing.test.js test/app-archive-confirmed.test.js test/app-handoff.test.js test/app-chat-wire.test.js`. Test unrelated non-lead progress, successor holds, exact card scope and cadence, fresh and stale verdicts, ordinary evidence racing dismissal, same-ID continuation, prompt-held dismissal, Archive before dispatch and during response, reopen, unsupported participants, and private projections.
- `npm --prefix viewer run test:browser -- test/app-needs.spec.js`. Verify the same system card controls and the dismissal result in the thread, using the isolated test helper.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-11

**Lanes:** intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `a04ce6e045613d19c39a0bb498283e5bc9abbfdf`. **State:** reserved.

**Changed since prior round:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|---------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- 2026-12-11 — Scope confirmed after PRs #364, #366, #368 and #369. Replaying the incident identified the Claude tab expansion mismatch.
- 2026-12-11 — The official Codex 0.172.0 rate-limit screen fixture reproduced the Wheelchair composer misclassification. The provider can consume input in the picker, but the current interface supplies no proof that the exact Enter did so. Collin chose prevention and recovery where Enter is known withheld. The study used source, the screen fixture and checked-in tests, without a live provider replay.
