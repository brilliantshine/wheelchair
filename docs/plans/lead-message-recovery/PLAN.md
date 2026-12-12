---
slug: lead-message-recovery
status: verifying
created: 2026-12-11
---

# Prevent lead messages from stalling

**Idea.** [IDEA.md](IDEA.md). The delivery path and replay evidence are in [MAP.md](MAP.md).

## Open Questions

None.

## Watch List

None.

## Decision Log

Decision 9 supersedes the recovery commitments in Decisions 1 and 3–8. The prevention and ordinary queue behavior remain in the current Spec.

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
| 9 | Split the receipt card, held-draft continuation, restart and ambiguous legacy receipt recovery into a dependent thread (card 0a33b11b-2bd2-4feb-891c-e756f0c52e03). | The prevention and delivery fixes can ship independently. | idea-change |

## Spec

### 1. Resolve the observed Claude receipt

In `connectors/claude/machine.js`, retain normalized exact comparison and also accept the exact normalized text obtained by expanding each expected tab to four ASCII spaces. Keep digest-only fallback behavior and the existing scope, row provenance, distinct-candidate, claimed-offset, linked steer and inline proof. For any selection with competing otherwise eligible rows, exact and expanded candidates enter the same ambiguity check. Apply the change to transcript receipt matching. Composer ownership still requires its existing exact text check. A match settles through ordinary positive reconciliation with zero new input. Keep the queued and inline Claude paths from #364.

### 2. Keep non-lead queues moving

In ordinary `canDeliver`, apply `hasUnresolvedOtherLead` only to lead targets. Preserve its use for lead delivery including Send now, the foreign head guard, restart, succession, inheritance, follow-through, planning and handoff. Keep every other ordinary per-target gate. While the lead's receipt remains pending, unrelated non-lead queue entries continue using their normal admission and timing.

### 3. Recognize the Codex model picker before input

```mermaid
flowchart TD
  queued["A message is ready for the Codex lead"] --> check{"Check the current pane before sending"}
  check -- Picker is visible --> hold["Keep the message queued"]
  hold -- User chooses Back --> back["Close the picker with Back in Agents"]
  back --> check
  check -- Composer is ready --> clear["Send through the normal delivery checks"]
  clear --> submit{"Did Enter have a clear outcome?"}
  submit -- Uncertain --> evidence["Wait for delivery evidence"]
  submit -- Confirmed --> usual["Settle the receipt normally"]
```

Teach the Codex connector to recognize the running rate-limit `Keep current model` picker as a modal using the bounded panel and its title and choices, including maintained wrapped forms. Add an upstream-derived synthetic fixture at the existing connector test boundary, including alternate selected rows and mere mention in scrollback. Treat the picker as a blocking overlay with no composer focus in the idle monitor and both enrolled lead input gates. The cursor marker alone is shared with a composer and cannot establish focus. Keep other CLI overlays, valid empty composers and genuine long-paste indicators working.

Ordinary and Send now enrolled Codex sends use this picker gate before paste, on the first post-paste observation, and again immediately before Enter. For the pre-paste gate, recapture the current pane after awaited transcript checks and receipt persistence, then run the current composer and Archive gates immediately before the pane paste command with no await between the final check and the command. A loaded tmux buffer is not pane input. On refusal, discard only that temporary buffer and use the existing no-effect bookkeeping. For the Enter gate, recapture after the awaited Send now turn check. Keep existing readiness, turn, switch, compaction, permission and synchronous Archive gates. Send no automated key to the picker. If the picker is seen before any possible pane input, use the existing no-effect path and keep the original queue position for ordinary delivery once the picker clears. If paste may already have happened, preserve existing buffered disposition when the machine stopped before sending Enter. The ordinary buffered Enter-only path obeys the same live picker gate. A failed or interrupted Enter call on the changed enrolled Codex path remains pending and evidence-only, even if a draft is still visible. Preserve the same receipt and existing positive reconciliation. The app must not clear the write-ahead Enter intent and use the generic buffered retry after that uncertain write. This applies to new ordinary and Send now attempts and retries made by the updated machine. Migration of already ambiguous legacy records belongs to the follow-up.

Restore the user's **Back** action in the Agents terminal. Reuse the scoped prompt observation and key-validation flow with a distinct recognized model-picker scope. Both automated input and unscoped terminal input still treat the picker as blocking. The adapter maps only Escape to Back when the current panel footer exposes its Back action. Bind the rendered action to the picker instance, pane generation, prompt/action epoch and visible action row. Route an explicit user Escape through the existing scoped prompt key path. Under the terminal locks, recapture and require the same exact live picker and action immediately before dispatch; refuse stale, mismatched, offscreen or unscoped input and any key other than Escape. Partial picker evidence blocks automated input but never authorizes a key. Keep existing terminal permission and Archive fences. This action closes the picker only and cannot send a queued or buffered draft. Keep the picker action in the terminal snapshot and exclude its open and clear observations from the hub permission-card path. The existing stuck-screen card is the queue notice when there is waiting work and can direct the user to **Back** for this picker. Actual permission prompts keep their existing card and hold behavior.

### 4. Contracts, guide and focused validation

Update the affected Threads and Agents terminal guide entries and index descriptions. Explain the picker hold and the user’s scoped Back action. Where the existing stuck-screen card sees an unresolved enrolled receipt, explain that Wheelchair is still checking whether the lead received the message. Preserve advice to inspect or close a prompt. When an enrolled receipt is unresolved, use inspection guidance for any visible draft and omit advice to clear it, send it, restart or resend. Draft advice for sessions without an unresolved enrolled receipt keeps its existing behavior. In the guide, say that closing the picker can make the composer usable and that the lead queue may still be waiting for delivery evidence, with no safe manual retry for an uncertain Enter in this release. Update hub or machine API docs if the scoped terminal contract changes. Repair affected guide source references under CONTRIBUTING.md. Leave the existing idle-backstop cards, enrolled receipt protocol and existing Archive cleanup behavior in place. The receipt recovery card, stricter automatic recovery of a known held draft, and legacy receipt retirement move to the dependent follow-up. Automatic prompt answers, non-lead delivery confirmation and the relay timeout are outside this plan.

- `bash machine/test/run.sh machine/test/codex-lead-recovery.test.js machine/test/lead-input.test.js machine/test/lead-terminal.test.js machine/test/lead-delivery-integration.test.js machine/test/lead-send-now-evidence.test.js machine/test/idle-backstop.test.js machine/test/name-guard.test.js`. Check Claude replay and ambiguity, official-picker-derived fixtures for normal use and scrollback, all three Codex picker gates including a picker that appears during awaited persistence before paste in both ordinary and Send now, zero automated keys on a visible modal, safe explicit Escape and refusals, ordinary non-picker composer behavior, uncertain Enter with a still-visible draft and evidence-only replay, and generation and Archive guards.
- `npm --prefix viewer test -- test/app-durable-lead-delivery.test.js test/app-durable-delivery-admission.test.js test/app-lead-receipt-limits.test.js test/app-idle-backstop.test.js test/app-lead-succession.test.js test/app-lead-succession-routing.test.js test/app-archive-confirmed.test.js`. Check non-lead progress with a pinned lead, foreign head and successor fences, existing quiet and prompt holds, evidence-waiting guidance for an unresolved enrolled receipt, and unchanged Archive sequencing.
- `npm --prefix viewer run test:browser -- test/app-terminal-controls.spec.js`. Verify visible scoped Back and refusal of stale or mismatching actions using the isolated test helper.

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
| Intent | major | Pre-paste recovery marker could gate drafts held for unrelated reasons. | upheld | Restrict the special state to a picker-blocked send. Preserve ordinary non-picker retries. Moved with the receipt recovery scope (Decision 9). |
| Intent | minor | Held-draft card omits that Restart lead replaces the live session. | upheld | Explain the restart consequence. Moved with the receipt recovery scope (Decision 9). |
| Mechanics | blocking | A legacy retry may overwrite the Enter-failure reason and conceal a possible earlier Enter. | upheld | A missing reason is insufficient. Legacy receipts with unproven Enter history need evidence-only handling before retry or release. Moved with the receipt recovery scope (Decision 9). |
| Mechanics | major | Opaque drafts may only get the generic prompt card. | upheld | Durable withheld-Enter provenance suffices for card eligibility. Require full-text proof only for same-pane Enter. Moved with the receipt recovery scope (Decision 9). |
| Mechanics | major | Pending on restart can mean clean no-match, incomplete transcript, or competing evidence. | upheld | Require exact retirement, positive proof of no Enter and no competing evidence from a verified source sweep before release. Moved with the receipt recovery scope (Decision 9). |


### Round 4 — 2026-12-11

**Lanes:** intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `c2a544241`. **Outcome:** unclean (2 blocking, 1 major and 3 minor upheld).

**Changed since Round 3:** Diff `8c182fcee` to `c2a544241`. The user's split choice removes the receipt-owned card, guarded held-draft continuation, restart fallback and legacy receipt migration. Review the remaining Codex picker gates, explicit Back action, and pending evidence for uncertain new Codex Enter in the narrowed scope. Check for any spec references or behavior that still depend on the split work.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | The split removed the scoped Back implementation rule but kept the promise. | upheld | §3 restores the explicit Escape-only flow. |
| Intent | minor | Historical decisions still sound like current recovery requirements. | upheld | Decision Log marks the scope superseded by Decision 9. |
| Intent | minor | Guide needs an honest next step for uncertain Enter. | upheld | §4 explains inspecting or closing the prompt and waiting for evidence. |
| Mechanics | blocking | A modal cannot close through the scoped handler without recognized visible action bindings. | upheld | §3 restores the recognized model-picker scope with the current visible Back row and fresh exact validation. |
| Mechanics | major | The pre-paste observation can precede awaited work and miss the picker. | upheld | §3 recaptures and checks after the awaited work in the final synchronous paste guard. |
| Mechanics | minor | The stuck-screen card recommends restart when it cannot clear uncertain delivery. | upheld | §4 preserves the hold and changes the ending to evidence-waiting guidance. |


### Round 5 — 2026-12-11

**Lanes:** intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `9f6453731`. **Outcome:** clean (2 minor upheld and resolved).

**Changed since Round 4:** Diff `c2a544241` to `9f6453731`. §§3–4 restore the scoped Back action, recheck Codex focus after awaited work before pane paste, and clarify waiting guidance for uncertain delivery. The Decision Log identifies the split scope.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | minor | Picker scope can emit a misleading Permission needed card. | upheld | §3 keeps the picker action in the terminal snapshot and uses the existing stuck-screen card for waiting work. |
| Mechanics | minor | Draft advice can encourage a user to change or resend an unresolved receipt. | upheld | §4 uses inspection and evidence-waiting guidance when an enrolled receipt remains unresolved. |


## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|---------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Claude tab expansion and competing receipt evidence (tricky) | Claude connector, lead-input fixture | Standard · Claude Sonnet 5.5 (xhigh) | wc-78a08549b954-worker-5 | Machine lead-input | done |
| T2 | Independent non-lead delivery, waiting guidance and Agents Back (tricky) | Viewer queue, idle guidance, terminal UI, API, focused tests | Standard · Claude Sonnet 5.5 (high) | wc-78a08549b954-worker-7 | Viewer Spec node and browser commands | done |
| T3 | Current Codex picker recognition and scoped Escape (tricky) | Codex connector, machine terminal and idle paths, API, focused fixtures | Standard · Claude Sonnet 5.5 (high) | wc-78a08549b954-worker-6 | Machine Codex recovery, terminal, idle and name guard | done |
| T4 | Live send checkpoints and uncertain Enter fencing (tricky) | Machine enrolled submit and integration fixtures | Standard · Claude Sonnet 5.5 (high) | wc-78a08549b954-worker-8 | Machine lead delivery, Send now and name guard | done |
| T5 | Bind Back to the live pane and the displayed row (tricky) | Codex observation, machine terminal and pane route, API contracts, machine fixtures | GPT-6.2 Sol sub-lead | wc-78a08549b954-sub-lead-3 | Terminal, picker and browser checks | done |
| T6 | Refresh stuck-screen advice when a receipt becomes unresolved (tricky) | Viewer idle verdicts and tests | GPT-6.2 Sol sub-lead | wc-78a08549b954-sub-lead-3 | Viewer Spec node command | done |
| T7 | Validate the optional connector capability (tricky) | Connector contract and machine test | GPT-6.2 Sol sub-lead | wc-78a08549b954-sub-lead-3 | Machine connector contract | done |

## Log

- 2026-12-11 — Scope confirmed after PRs #364, #366, #368 and #369. Replaying the incident identified the Claude tab expansion mismatch.
- 2026-12-11 — The official Codex 0.172.0 rate-limit screen fixture reproduced the Wheelchair composer misclassification. The provider can consume input in the picker, but the current interface supplies no proof that the exact Enter did so. Collin chose prevention and recovery where Enter is known withheld. The study used source, the screen fixture and checked-in tests, without a live provider replay.
- 2026-12-11 — Pending review decision after Round 3: offer to split receipt recovery after a send has begun. The parent would retain the Claude match, independent worker queues, the Codex picker guard and its scoped Back action, and evidence-only handling for new uncertain Enter calls in the protected path. The proposed split owns receipt cards and safe continuation or restart, including uncertain legacy receipts. Exact saved child: {"title":"Recover a held lead draft safely","summary":"Split from lead-message-recovery (docs/plans/lead-message-recovery/PLAN.md on branch wc/78a08549b954). Build the card and safe recovery for a lead receipt stuck after an attempted send. A dismissal rechecks without resending a possible Enter. When Wheelchair can prove it withheld Enter and still owns the draft, support a single safe continuation or a verified restart path. Cover older receipts whose Enter history may be ambiguous. Start from the pre-split recovery spec and Review Rounds 1–3 in that plan. The parent fixes the Claude match and cross-agent queue block, detects the Codex picker before input and lets the user close it. Wait for the parent to merge.","depends_on_parent":true,"group":"Agents & workflow"}.
- 2026-12-11 — Split decision card 0a33b11b-2bd2-4feb-891c-e756f0c52e03 answered “Split it off” (Decision 9).
- 2026-12-11 — Stub handoff complete for review approval 0a33b11b-2bd2-4feb-891c-e756f0c52e03. Posted stub card 36d61cc1-afa3-41aa-800e-d0c82cd739a5. Exact child details: {"title":"Recover a held lead draft safely","summary":"Split from lead-message-recovery (docs/plans/lead-message-recovery/PLAN.md on branch wc/78a08549b954). Build the card and safe recovery for a lead receipt stuck after an attempted send. A dismissal rechecks without resending a possible Enter. When Wheelchair can prove it withheld Enter and still owns the draft, support a single safe continuation or a verified restart path. Cover older receipts whose Enter history may be ambiguous. Start from the pre-split recovery spec and Review Rounds 1–3 in that plan. The parent fixes the Claude match and cross-agent queue block, detects the Codex picker before input and lets the user close it. Wait for the parent to merge.","depends_on_parent":true,"group":"Agents & workflow"}.
- 2026-12-11 — Ready check: the hub and machine answered through the thread session relay, both running services booted from the same canonical checkout at 5f5ef6a52, both providers launched on this thread, Codex preflight passed, and no planning assignment is live.

- 2026-12-11 — T1 first attempt left the first-queued selection unchecked for competing exact and expanded attachment evidence. The replacement brief requires that case and HTTP reconciliation with unchanged input counts.

- 2026-12-11 — T2 and T3 first attempts used different action values for Back. The replacement briefs fix the wire shape and require partial picker, wrapped action row, last recapture and permission lifecycle safeguards.

- 2026-12-11 — T4 first attempt recaptured before Enter but allowed a stale pane identity and an unconfirmed current Codex composer through that guard. Replacement requires both to refuse without sending.
- 2026-12-11 — Choice: T2, `viewer/pages/term-view.js`: Back requires Typing to be on (otherwise it shows guidance and sends nothing), as in the first attempt.
- 2026-12-11 — Choice: T2, `viewer/pages/term-view.js`: the control is shown when the labeled action is recognized even if its row is offscreen; clicking then explains how to see Back.
- 2026-12-11 — Choice: T2, `viewer/pages/term-view.js`: every non-navigation key other than Escape is refused client-side on a picker, not only the prompt action keys; navigation keys keep their existing unscoped path.
- 2026-12-11 — Choice: T2, `viewer/app/delivery-checks.js`: the unresolved-receipt ending replaces the restart advice for every stuck reason, not only draft.
- 2026-12-11 — Choice: T2, `viewer/app/lead-input.js`: kept the hub-side picker ignore as an inline guard plus the existing small test, per the brief's allowance.
- 2026-12-11 — T2 accepted (band: self): Seven Node files rerun with 186 passing and terminal browser coverage rerun with 18 passing across Chromium and Firefox. The page and machine agree on the cancel action and Back label.
- 2026-12-11 — Choice: T4, `leadInputEnterEvidenceOnly` doubles as the switch for the strict pre-Enter composer recheck, so other providers keep overlay-only pre-Enter semantics and no provider name appears in machine code (`machine/lib/lead-input.js`).
- 2026-12-11 — Choice: T4, Stale instance/generation/account at pre-Enter is recorded as buffered with `stale_pane_identity_before_enter` through the existing buffer-without-Enter path, rather than no_effect, because the paste already happened (`machine/lib/lead-input.js`).
- 2026-12-11 — Choice: T4, The final check also compares the account, like the pre-paste identity check (`machine/lib/lead-input.js`).
- 2026-12-11 — Choice: T4, Exact-draft fallback for a retry whose observation carries no digest uses the adapter's own `observeTerminalState` draft text (`machine/lib/lead-input.js`).
- 2026-12-11 — Choice: T4, The Archive pre-paste refusal wins only when the pane recapture passes; if both fail the pane reason is reported (`machine/lib/lead-input.js`).
- 2026-12-11 — Choice: T4, Post-paste observation stays overlay-only; the existing post-paste composer checks cover the rest (`machine/lib/lead-input.js`).
- 2026-12-11 — Choice: T4, The fake is a shared helper file instead of inline in each test (`machine/test/helpers/lead-picker-fake.js`).
- 2026-12-11 — T4 accepted (band: self): Focused rerun had 34 passing and the same settings name-guard failure as the comparison commit. Verify the real Codex opt-in and picker capture in the integrated machine suite.
- 2026-12-11 — Choice: T3, Wrapped footer `... esc` / `back`: the action row is the `back` row, only when it is the row directly after `esc` on the screen; a gap or any other shape is a partial picker (connectors/codex/machine.js).
- 2026-12-11 — Choice: T3, `label` in the request is optional but must be `Back` when present; `scope`, `epoch`, `action_row` are required (lead-terminal.js validatePermissionResponse).
- 2026-12-11 — Choice: T3, Any key other than Escape is `key_not_permitted_for_action`; a changed picker body is a new refusal `prompt_content_mismatch` (lead-terminal.js).
- 2026-12-11 — Choice: T3, The live recapture applies only to picker requests, so existing permission behaviour is unchanged (lead-terminal.js handleKeyLocked).
- 2026-12-11 — Choice: T3, Held permission prompt is stored as `lead_terminal.held_prompt` and is not shown in the snapshot while the picker is active (lead-terminal.js, service.js).
- 2026-12-11 — Choice: T3, Request with `interrupt` on a picker screen is refused by the picker guard or `dialog_has_focus`; both are zero-key refusals (lead-terminal.js).
- 2026-12-11 — Choice: T3, Extra fixtures `wrapped-after-dot`, `wrapped-before-dot`, `wrapped-gap` added (machine/test/fixtures/codex-picker).
- 2026-12-11 — T3 accepted (band: self): Focused rerun had 70 passing and the same settings name-guard baseline failure. Checked exact scope, Back row and live recapture, no picker permission events, and recovery of an actual permission prompt covered by the picker.
- 2026-12-11 — Choice: T1, The cross-kind rule compares exact versus expanded, not "any two attachments", so same-kind attachments keep first-unclaimed order and a tab-free receipt behaves exactly as before (`connectors/claude/machine.js`, top-level selection).
- 2026-12-11 — Choice: T1, Competition is symmetric: exact-before-expanded and expanded-before-exact are both `pending`, including a human row before an attachment (same file).
- 2026-12-11 — Choice: T1, A positively linked `send_now` steer skips the human-versus-attachment comparison, because its link is stronger evidence (same file).
- 2026-12-11 — Choice: T1, Human rows after the first attachment are not counted as separate prompts, and consumption is not required to match the attachment's kind, so a mixed-kind linked or no-id consumption still settles as before (same file; `resolveQueued` unchanged).
- 2026-12-11 — Choice: T1, Ambiguity returns `pending`, not `queued`, so a contested attachment is not claimed by this receipt (same file).
- 2026-12-11 — Choice: T1, Expansion applies only when the receipt text holds a tab; edge tabs are already removed by the existing trim, so only interior tabs are observable (`claudeReceiptTextMatch`).
- 2026-12-11 — Choice: T1, The HTTP test drives a real `submit` through the fake tmux (pane flips to a pasted draft on paste and back on Enter) and uses an empty `❯ ` composer, because the real Claude composer reads `readyClaude`'s placeholder as a draft (`machine/test/lead-input.test.js`, test 15).
- 2026-12-11 — Choice: T1, Ran seven neighbouring suites beyond the brief's one command to cover the existing fixtures the brief named, which live outside my files (validation only; no edits there).
- 2026-12-11 — T1 accepted (band: self): Focused rerun passed 18 tests. HTTP lookup settled a pending tab-expanded receipt with unchanged pane input counts, and competing exact and expanded evidence stayed pending.

- 2026-12-11 — Integration uses the actual Codex adapter opt-in and snapshot recognizer in the submit fixtures. The older buffered-retry fixture now withholds Enter on a picker so it still exercises the same Enter-only retry safely.
- 2026-12-11 — Integration treats two distinct expanded Claude candidates as competing without changing exact-only queue order. The expanded attachment also has to belong to the main transcript session.
- 2026-12-11 — Verification 1 found five gaps on the checked commit. Remediation 1 records them and their ownership.
- 2026-12-11 — T5–T7 fixed all five verification gaps. Comparison worker admission required active build progress tasks after verify progress had replaced them, so the sub-lead integrated the fixes on the feature branch and kept the plan at verifying.
