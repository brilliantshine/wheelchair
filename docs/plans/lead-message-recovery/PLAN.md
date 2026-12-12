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
| 7 | Reuse ordinary receipt lookup and the existing Enter-only route. Persist a dismissal authorization at the hub and use the machine's same-receipt write-ahead Enter claim. | The check itself sends no input and can safely observe newer evidence after a lost reply. | review-round-1 |
| 8 | Limit same-pane continuation to a complete single-row ASCII capture. For longer, wrapped or otherwise unprovable drafts known to be held before Enter, guide the user through the existing Restart lead action. | Restart can discard the original draft only after exact stop and known withheld Enter. The original queued message then stays in order. | review-round-2 |

## Spec

### 1. Resolve the observed Claude receipt

In `connectors/claude/machine.js`, retain normalized exact comparison and also accept the exact normalized text obtained by expanding each expected tab to four ASCII spaces. Keep digest-only fallback behavior and the existing scope, row provenance, distinct-candidate, claimed-offset, linked steer and inline proof. For any selection with competing otherwise eligible rows, exact and expanded candidates enter the same ambiguity check. Apply the change to transcript receipt matching. Composer ownership still requires its existing exact text check. A match settles through ordinary positive reconciliation with zero new input. Keep the queued and inline Claude paths from #364.

### 2. Keep non-lead queues moving

In ordinary `canDeliver`, apply `hasUnresolvedOtherLead` only to lead targets. Preserve its use for lead delivery including Send now, the foreign head guard, restart, succession, inheritance, follow-through, planning and handoff. Keep every other ordinary per-target gate. While the lead's receipt remains pending, unrelated non-lead queue entries continue using their normal admission and timing.

### 3. Recognize the Codex model picker before input

Teach the Codex connector to recognize the running rate-limit `Keep current model` picker as a modal using the bounded panel and its title and choices, including maintained wrapped forms. Add an upstream-derived synthetic fixture at the existing connector test boundary, including alternate selected rows and mere mention in scrollback. Treat the picker as a blocking overlay with no composer focus in the idle monitor and both enrolled lead input gates. The cursor marker alone is shared with a composer and cannot establish focus. Keep other CLI overlays, valid empty composers and genuine long-paste indicators working.

Ordinary and Send now enrolled Codex sends share the gate before paste and immediately before Enter, recapturing after any awaited turn check. Honor the exact active turn binding on initial Send now, the existing switch, compaction and permission holds, and the final synchronous machine Archive fence. The automated gate sends no key to answer a prompt. Give a user in the Agents terminal a scoped way to close this picker. Reuse the terminal prompt observation and key-validation flow with a distinct model-picker scope. When the current panel and its Back action are fully visible, expose a single Escape action bound to that picker instance, pane generation and action epoch. The machine recaptures and verifies the exact current panel and visible action immediately before sending Escape, with the existing terminal and Archive guards. Reject unscoped Escape, Enter, paste and stale or mismatching actions while the picker owns focus. A screenshot with only partial picker evidence still blocks automation and offers no scoped action until the user can see the Back action. If it refuses before any possible pane input, keep the queue position and let ordinary delivery resume after the prompt clears. Bind ordinary and Send now Codex writes to the exact original physical pane before paste. Persist the recovery-owned provenance with the pre-paste intent so an interrupted process cannot expose an intermediate generic retry. When the picker is detected after a possible paste, keep that marker and the original binding on every pre-Enter return. This includes the first post-paste classifier return and the later Enter gate. The initial submit can still continue directly through Enter when all initial gates pass. Once the machine may have sent Enter, the withheld-Enter path is permanently ineligible. Require the normal exact full-draft retry gates for subsequent input. A lost response, interrupted write-ahead Enter intent, or failed tmux Enter call is possible Enter. Change the current failed-Enter branch on the protected Codex path to keep the persisted possible-Enter claim, return pending and perform evidence-only reconciliation even when a draft remains visible. Treat an older Codex buffered receipt with reason `tmux_enter_failed` as possible Enter before every lookup, submit, finalize and stop transition. Preserve or restore its pending possible-Enter state durably. Expiry, absence of the composer draft and even exact pane stop cannot turn that receipt into proven unsent. It can then settle only on independent applicable receipt evidence. Existing already-settled records are outside this migration. Reuse existing journal and owned-draft fields where they carry this exact provenance. Recovery does not strengthen a legacy generic buffered flag into withheld-Enter proof.

### 4. Show and dismiss a card for the exact unresolved lead receipt

Use the existing idle backstop and system needs card rendering. On a fresh idle or idle-blocked verdict for the active, ready, live enrolled lead, the machine can report the exact unresolved ordinary or Send now receipt, either possible Enter or positively withheld Enter. Bind the candidate to the original receipt and pane generation, session incarnation, account and machine. Require the sample to follow dispatch and the latest hub turn boundary. Exclude initialization, consultation and unenrolled input. Stale, missing, already terminal and replaced receipts do not create a card. Positive ordinary evidence can settle at any time. A live quiet lead with a verified owned draft may report the candidate on idle-blocked.

Persist the ownership privately and show one open delivery card per session. Reuse the existing prompt, draft or unclear-screen advice where relevant. The receipt card says dismissal checks whether the lead received the message and may finish sending a draft when the app can prove Enter was held. Dismissing a separate queue-held prompt card does not authorize checking or retrying a receipt. An existing open queue-held card continues to show until it closes and its hold survives dismissal. On the next valid verdict with a matching eligible receipt and no open card, choose the receipt card before considering recreation of the queue-held card, including on a blocked-draft verdict. Leave the queue-held hold in place until a fresh normal idle clears it. A normal idle can clear that hold but cannot dismiss the receipt card. When a current owned-draft observation confirms the picker is gone and identifies the exact held draft, only an authorized Enter-only dispatch for that receipt may bypass its queue-held prompt hold. The hold stays on every other send and is cleared by the existing idle path. Show recent positive evidence as “Picked up” or “Queued in the lead.” Show a completed check with inconclusive evidence as “Still waiting for confirmation.” A current later verdict can offer a fresh check, at the normal cadence. Withheld Enter is a distinct card state. If the full owned draft is verifiable, explain the one guarded same-pane continuation. If the draft is too long, wrapped, collapsed or otherwise unverifiable, show “Draft held before sending” and explain how to use the existing Restart lead action in Agents when eligible. The stopped-lead restart panel is the corresponding path once the lead is stopped. Explain that restarting only releases the message when the app can confirm the original pane stopped before submitting the draft. If restart is unavailable, show that the draft is still held. Browser Enter on arbitrary and unverified drafts retains the existing guard. When Enter is uncertain, tell the user that the lead queue is still waiting for evidence and that retyping can duplicate the message. The user can inspect or close a visible picker in Agents while evidence checks continue. With no proof, leaving the receipt pending is the supported outcome. While a check is outstanding, keep exactly one check for the receipt. Dismissal of a receipt card sends no message to the lead.

### 5. Check once, retry an owned draft once

Under thread coordination, save the user's dismissal of the exact current receipt card and reuse the ordinary reconciliation lookup. Only the user's dismissal of that card can authorize submitting an owned draft through this recovery flow. A lost lookup reply can be re-read because the lookup and its replay send no keys. Save the check outcome on the existing card under the thread guard. The same card may produce at most one continuation. Positive ordinary evidence wins and closes the action through existing receipt and completion handling. When Enter may have occurred and the lookup remains inconclusive, leave the reservation pinned. A later positive match may still settle it.

Use the existing buffered Enter-only submit with the same ID and queue position. Preserve serialized authority checks at both ends. The hub records the exact receipt/pane binding and one authorization in the same save that consumes the dismissal. Generic buffered delivery cannot submit a Codex draft marked as held by this picker guard before that authorization. A versioned capability and an explicit flag on the existing submit distinguish guarded retries; an unsupported peer cannot dispatch one and a new machine refuses a legacy buffered submit on a recovery-owned receipt. Old receipt formats can still be reconciled. A changed or retired binding cancels the authorization with no keys. A held Send now entry becomes ordinary for this continuation and waits for the prior turn to settle. Keep regular completion, usage, permission, switch, compaction, foreign receipt, handoff and succession gates. A draft-blocked verdict only bypasses the queue-held prompt gate for the exact authorized receipt as described above.

For the actual Enter, require the original ready physical pane, ownership of the draft for this receipt and input epoch, and an exact complete view of the literal payload. The ordinary trimmed draft text and its digest cannot prove this. Support a bounded Codex capture where the whole live composer is visible, a single printable ASCII draft fits without wrapping or horizontal clipping, the raw row agrees exactly with the expected text, and the captured cursor is at the expected end immediately after the last byte. Check active composer focus and its bounds independently from the caret text. Require an unbroken owned-draft epoch and known unchanged provider/input state, including no observed edit, recall or modal since the latest check. Never infer lossless capture from an opaque indicator, a cropped or wrapped row, stripped whitespace, a cursor or viewport mismatch or a comparison of trimmed text. If the connector cannot positively establish these conditions from a consistent fresh capture, keep the draft held. Recheck on the machine after awaited turn checks and before writing. A failed pre-key check types nothing. When proof and admission hold, persist one possible-Enter claim using the existing receipt before issuing Enter. Any replay after that claim is evidence-only, even when the tmux response was lost or failed. There is no same-pane repaste fallback.

For a recovery-owned draft with durable withheld-Enter proof that cannot be checked in full, retain the hub entry and original reservation while the old pane could still have the draft. An empty screen alone cannot retire it. A user-initiated Restart lead uses the existing exact stop, receipt lookup and successor queue workflow. Require confirmed retirement of the bound original pane/process and reconcile positive or plausible competing input evidence before finalizing that receipt as permanently unsent. Require that no live continuation or possible Enter claim remains. If any gate is uncertain, keep the original reservation and successor fence. Otherwise retire the original receipt, discard only the old draft and let the unchanged queued message return to ordinary delivery in its original position after successor admission. A grant for same-pane Enter never travels to a successor. Positive evidence wins. Give proof or custody to Archive without reviving delivery.

Use the short confirmed-Archive admission guard around the continuation dispatch, with remote waits outside the guard. Once Archive wins admission, no new dispatch starts. Calls already admitted can contribute scoped evidence after Archive commits and the machine's synchronous input fence forbids keys after installation of the local fence. Reopen, handoff and successor panes do not revive an authorization. Keep private recovery metadata out of public projections.

### 6. Contracts, guide and focused validation

Update the machine and hub API docs where their recovery and card contracts change, and the existing system needs card rules for the distinction between prompt dismissal and receipt dismissal. Update the guide's Threads and Agents terminal entries and their index descriptions for the scoped Back action, what the card checks, the restart path for an unverifiable held draft, why uncertain Enter stays pending, and the Archive cutoff. Repair affected source references under CONTRIBUTING.md. Existing card styling is sufficient. Automatic prompt answers, non-lead delivery confirmation, relay timeout and retry after uncertain Enter are outside this plan.

- `bash machine/test/run.sh machine/test/codex-lead-recovery.test.js machine/test/lead-input.test.js machine/test/lead-terminal.test.js machine/test/lead-delivery-integration.test.js machine/test/lead-send-now-evidence.test.js machine/test/idle-backstop.test.js machine/test/name-guard.test.js`. Test Claude expansion and ambiguity, the upstream-derived picker at both send gates, explicit scoped Escape and refusals, exact draft vs trimmed, wrapped, opaque and foreign drafts, ambiguous tmux Enter failure and legacy receipts across all release paths, both early post-paste and final-gate holds, one Enter across lost response or restart, confirmed retirement fallback, and Archive and pane identity guards.
- `npm --prefix viewer test -- test/app-durable-lead-delivery.test.js test/app-durable-delivery-admission.test.js test/app-lead-receipt-limits.test.js test/app-idle-backstop.test.js test/app-lead-succession.test.js test/app-lead-succession-routing.test.js test/app-archive-confirmed.test.js test/app-handoff.test.js test/app-chat-wire.test.js`. Test unrelated non-lead progress, successor holds, exact card scope and cadence, fresh and stale verdicts, ordinary evidence racing dismissal, same-ID continuation, prompt-held dismissal and receipt-card priority on the next blocked verdict, restart fallback and successor fencing, Archive before dispatch and during response, reopen, unsupported participants, and private projections.
- `npm --prefix viewer run test:browser -- test/app-needs.spec.js`. Verify the system card controls and dismissal result using the isolated test helper. Run `npm --prefix viewer run test:browser -- test/app-terminal-controls.spec.js` for the visible scoped Back action and stale or mismatching input.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-11

**Lanes:** intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `a04ce6e045613d19c39a0bb498283e5bc9abbfdf`. **Outcome:** unclean (3 blocking, 1 major and 3 minor upheld or downgraded).

**Changed since prior round:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A second recovery submit path duplicates existing Enter-only retry. | downgraded to minor | §5 reuses the existing path and drops the second machine API. Dismissal remains the agreed trigger for picker recovery. |
| Intent | minor | Dismissal lookup duplicates ordinary reconciliation. | upheld | §5 uses ordinary lookup and needs no machine journal for a no-input check. |
| Intent | minor | The card needs guidance when a receipt stays uncertain. | upheld | §4 explains the continued hold, using Agents to inspect the prompt and the duplicate risk of retyping. Restart or manual resubmission cannot prove non-delivery. |
| Mechanics | blocking | An owned draft keeps the ordinary prompt hold in place and prevents its authorized continuation. | upheld | §4–5 allow a narrow bypass only for the exact held draft and its authorized Enter-only send. |
| Mechanics | major | Browser terminal cannot exit the modal using existing unscoped keys. | upheld | §3 adds the verified scoped Escape action using the existing prompt key flow. |
| Mechanics | blocking | Codex's trimmed draft can compare equal after text was changed. | upheld | §5 requires a bounded complete raw view and matching cursor, original ownership and fresh pane proof. |
| Mechanics | blocking | Failed tmux Enter may return automatic buffered retry. | upheld | §3 and §5 keep possible Enter pending and evidence-only. |


### Round 2 — 2026-12-11

**Lanes:** intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `e26a4d4d554919b264de40842733d84fd25fed44`. **Outcome:** unclean (2 blocking, 2 major and 2 minor upheld or downgraded).

**Changed since Round 1:** Review the delta from `a04ce6e04` to `e26a4d4d554919b264de40842733d84fd25fed44`. §§3–6 add scoped closing of the picker, fail closed after ambiguous Enter, use ordinary receipt lookup and buffered submit, add a bounded raw composer check, and limit the prompt-hold bypass to an authorized original receipt.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Real multiline or opaque drafts lack a recovery exit. | upheld | §4–5 describe the existing Restart lead path for proven withheld Enter, gated by exact pane retirement and evidence settlement. |
| Intent | minor | The narrow same-pane continuation has disproportionate machinery. | upheld | Decision 8 discloses its bounded eligibility. Keep the existing guarded Enter-only route and reserve the ordinary restart path for other proven held drafts. Browser submission of an unverified draft could change the sent payload. |
| Mechanics | blocking | First post-paste return can expose a generic buffered retry before the guarded Enter check. | upheld | §3 persists provenance before paste and carries the marker on every protected pre-Enter return. |
| Mechanics | blocking | Stop or finalize can treat a legacy failed Enter as unsent. | upheld | §§3, 5 migrate it to possible Enter consistently and forbid release on a stop alone. |
| Mechanics | major | A fresh blocked verdict can recreate the generic card and starve the receipt card. | upheld | §4 gives eligible receipt cards priority once the earlier open card closes, preserving the queue hold. |
| Mechanics | minor | Agents guide and index omit the scoped Back action. | upheld | §6 includes both. |


### Round 3 — 2026-12-11

**Lanes:** intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `8c182fcee8f2fe4e2ed7956f0b99ff1f5eb4f544`. **Outcome:** unclean (1 blocking, 3 major and 1 minor upheld).

**Changed since Round 2:** Diff `e26a4d4d5` to `8c182fcee8f2fe4e2ed7956f0b99ff1f5eb4f544`. Review the pre-paste lineage, ambiguous legacy failures through stop and finalize, receipt-card precedence, and the restart path and guide for proven withheld Enter with an unprovable draft.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Pre-paste recovery marker could gate drafts held for unrelated reasons. | upheld | Restrict the special state to a picker-blocked send. Preserve ordinary non-picker retries. Pending split decision. |
| Intent | minor | Held-draft card omits that Restart lead replaces the live session. | upheld | Explain the restart consequence. Pending split decision. |
| Mechanics | blocking | A legacy retry may overwrite the Enter-failure reason and conceal a possible earlier Enter. | upheld | A missing reason is insufficient. Legacy receipts with unproven Enter history need evidence-only handling before retry or release. Pending split decision. |
| Mechanics | major | Opaque drafts may only get the generic prompt card. | upheld | Durable withheld-Enter provenance suffices for card eligibility. Require full-text proof only for same-pane Enter. Pending split decision. |
| Mechanics | major | Pending on restart can mean clean no-match, incomplete transcript, or competing evidence. | upheld | Require exact retirement, positive proof of no Enter and no competing evidence from a verified source sweep before release. Pending split decision. |


## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|---------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- 2026-12-11 — Scope confirmed after PRs #364, #366, #368 and #369. Replaying the incident identified the Claude tab expansion mismatch.
- 2026-12-11 — The official Codex 0.172.0 rate-limit screen fixture reproduced the Wheelchair composer misclassification. The provider can consume input in the picker, but the current interface supplies no proof that the exact Enter did so. Collin chose prevention and recovery where Enter is known withheld. The study used source, the screen fixture and checked-in tests, without a live provider replay.
- 2026-12-11 — Pending review decision after Round 3: offer to split receipt recovery after a send has begun. The parent would retain the Claude match, independent worker queues, the Codex picker guard and its scoped Back action, and evidence-only handling for new uncertain Enter calls in the protected path. The proposed split owns receipt cards and safe continuation or restart, including uncertain legacy receipts. Exact saved child: {"title":"Recover a held lead draft safely","summary":"Split from lead-message-recovery (docs/plans/lead-message-recovery/PLAN.md on branch wc/78a08549b954). Build the card and safe recovery for a lead receipt stuck after an attempted send. A dismissal rechecks without resending a possible Enter. When Wheelchair can prove it withheld Enter and still owns the draft, support a single safe continuation or a verified restart path. Cover older receipts whose Enter history may be ambiguous. Start from the pre-split recovery spec and Review Rounds 1–3 in that plan. The parent fixes the Claude match and cross-agent queue block, detects the Codex picker before input and lets the user close it. Wait for the parent to merge.","depends_on_parent":true,"group":"Agents & workflow"}.
- 2026-12-11 — Split decision card 0a33b11b-2bd2-4feb-891c-e756f0c52e03 issued after Round 3. Awaiting choice.
