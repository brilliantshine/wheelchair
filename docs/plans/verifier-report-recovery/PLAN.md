---
slug: verifier-report-recovery
status: ready-for-review
created: 2026-12-12
---

# Recover missing verifier reports

**Idea:** `IDEA.md`.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan in Thorough mode and use the confirmed idea. | Collin chose Thorough and confirmed the recovery, replacement and runbook scope. | user |
| D2 | Recover only an original verifier and turn supported by matching evidence. | The same checkout can produce a later, unrelated answer. The original Mockups report association remains unproven. | defaulted |
| D3 | Use the active build's replacement authority and current verification slot. | A missing report gives the owners a recovery decision while the build still needs an eligible verification result. | defaulted |
| D4 | Build a shared exact-turn lookup and reservation for the affected legacy comparison verifier path. | The ordinary report follow-up is still an unopened stub. It can extend this interface to its other report paths. The Mockups thread retains its own verification work. | defaulted |
| D5 | Use the existing comparison status and roster surface for the new status and reason. | A status line and the existing replacement command are enough to identify and recover the attempt. No separate mockup is needed for that change. | defaulted |
| D6 | Reserve the first eligible Stop on the machine and preserve the same priority at hub intake. | A resend can otherwise overtake the original while its rollout is unreadable. | review-round-1 |
| D7 | Carry machine recovery exhaustion to the hub as unresolved evidence for the exact attempt. | When no completion can be proven, the build still needs a visible recovery state. | review-round-1 |
| D8 | Authorize recovery for the proven successor of the round owner. | Mockups already switched sub-leads. The replacement must stay in the inherited round and pass report intake there. | review-round-1 |
| D9 | Protect the predecessor's sources before retirement and commit slot replacement after launch is proved. | Cleanup can release captures and a definitive refusal can strand a speculative roster child. | review-round-1 |
| D10 | Use the durable staging order for original Stop admission and keep a post-expiry exact-turn lookup. | A direct resend can arrive before the older staged original drains, and its source can become readable just after an unresolved notice. | review-round-2 |
| D11 | Give the proven successor the operations needed to complete the exact inherited cohort. | The successor needs to receive results, operate the saved roster and publish both retained and replacement results. | review-round-2 |
| D12 | Settle refused and uncertain replacement launches on both services under the original attempt identity. | A prepared record or a dispatched pane that disappears must not fence the slot forever. | review-round-2 |
| D13 | Let the proven round owner retry an inherited selected BLOCKED result through the existing blocked-result rules. | Recovering that result must still let the build address the setup problem. | review-round-3 |
| D14 | Hold an admitted-but-unconfirmed replacement's completion until the slot is settled. | A fast replacement can finish before the hub has its launch receipt. | review-round-3 |
| D15 | Use a fresh round when older saved records cannot prove inherited round authority. | Keep the earlier round and all its evidence. Require the entire eligible cohort to pass at the current checked revision. | review-round-3 |
| D16 | Talk about the recovery approach before continuing review (check-in card e5281fa4-94e8-442d-b64a-dad5d0c531eb, round 3). | Pending follow-up decision: whether a successor should open a fresh round or continue the saved round when ownership can be proven. | user |

## Spec

### Keep the original completion

- For legacy Codex planned comparison verifiers, handle both a rollout absent at valid first binding and an unreadable or empty rollout after established binding. After current session, startup marker where required, pane, suppression and archive checks, preserve the original Stop in the existing durable raw-event spool before acknowledging custody. Freeze its original session and launch identity, pane, claimed Codex thread/source evidence, observation boundary and delivery ID. Revalidate the exact binding and turn at promotion. A conflicting, stale or suppressed Stop cannot complete the turn. Keep prompt and archive fences, bound retry and retention, and let other owners drain while this Stop waits.
- Reserve the first eligible Stop durably at machine custody, keyed to the exact verifier launch and comparison attempt. Route both arrivals through one per-attempt admission. Before a direct hook can claim the attempt, consider older durable staged Stops for the same exact launch in staging order, even when they have not started validation. Validate those entries under the same admission guard and use the same reservation after restart. An invalid older entry cannot claim priority. Use the staging receipt and stable delivery identity to order and deduplicate, without consulting a transcript for a later candidate first. A later Stop or resend for that attempt cannot publish a competing report while the first reservation is pending or substitute its turn after it settles. Deduplicate the same delivery. Other verifiers continue independently. Proving the first Stop invalid releases its claim through the same durable admission rules, without accepting the invalid Stop.
- On machine retry exhaustion, persist a separate unresolved observation for the reserved attempt before releasing raw-spool custody. Relay it with an idempotent delivery identity through durable intake and retain the evidence while acknowledgment is missing. The hub records it against the exact active attempt, even if no completion was accepted. This authenticated observation has no report body, verdict, or authority to finish the turn. Ignore stale notices for a superseded attempt or one with a selected report. Notice acknowledgment settles transfer only. Keep the original delivery ID, launch and pane identity, source identity and turn boundary in private durable state on the machine for 24 hours after exhaustion or until normal archive cleanup. While retained, a bounded background recheck when the bound source becomes readable, or an explicit reconciliation of the exact attempt by its authorized owner, may resume only the reserved original lookup. Recheck the original reservation and replacement guards. At retention expiry, leave the unresolved status and its safe reason visible and keep replacement available. A later resend cannot claim the reserved turn.
- On the hub, use the parent durable event intake. When the event already carries a report that meets the existing acceptance rules, select locally. Otherwise atomically save the pending extraction and accepted completion before acknowledgment, with the original verifier, run, approval, revision, round, slot, completion identity and source evidence. Let bounded background work survive restart without a new hook and without blocking other threads. Preserve the first eligible completion while it is pending. Keep selection and transfer as distinct saved steps. Give the ordinary report follow-up a reusable private lookup contract and work identity. Scope enablement in this change to legacy Codex comparison verifiers and keep one reservation per original attempt.

### Match and deliver the report once

- Resolve a read against the exact verifier and its original turn by provider turn ID or independently proven source boundaries. Resolve raw rollout offsets at the machine, where complete source records can be checked before redaction and deduplication. Use the existing authenticated machine channel and keep report text and source evidence private. A later answer, incomplete span, conflicting association or source without the required proof cannot supply the original report.
- Reuse the comparison acceptance guards and idempotent registration. On a match, let only the original active attempt select the report, then use the existing private journal transfer and matching receipt. Duplicate Stops, delayed receipts and service restarts cannot create a second selection or delivery.

### Show an unresolved report and allow authorized replacement

- When bounded recovery cannot establish the report, expose a durable unresolved state on the affected verification attempt using existing comparison status. Give the owning build's active sub-lead enough information in its comparison roster to identify the exact round, slot and verifier to recover, with a safe reason. Report bodies and private source evidence stay in their existing custody. Preserve the unresolved attempt across restart and display its relationship to a replacement in the roster.
- Reuse explicit comparison replacement for the authorized active build sub-lead. Support the original round owner and its verified build successor. Persist successor authority bound to the exact predecessor starter and instance, inherited build, machine, round, approval and revision, and validate it at both hub and machine. The hub records the link when the current lead starts a replacement build sub-lead for the same frozen approval, run, worktree and machine, after confirming that the immediate predecessor is stopped and that its saved identity matches the prior owner. For a successor already running at upgrade, establish the link only when authenticated saved start and predecessor evidence proves those same facts. Use the existing successor capture-grant evidence where applicable, including its predecessor chain, and corroborate instance identities on the machine. Persist the grant on both services before permitting the operation. Refuse missing, ambiguous or unrelated authority.
- Under that grant the active successor can read the exact inherited roster and eligible verifier reports, seal it, and perform its existing omission operation with the original omission proofs and eligibility guards. It can reconcile and replace the exact current unresolved predecessor, and it can use the existing BLOCKED replacement operation when an inherited verifier has an authenticated selected BLOCKED result. Apply the same exact predecessor, slot, revision, and run checks at the machine and hub. Checkpoint and publication accept its exact ordered inherited cohort, including an unchanged eligible report from the original starter in another slot. Keep historical starter and child identities. Do not widen worker or unrelated round authority.
- Route an original report that wins during or after succession once to the current proven round owner, retaining its original verifier and starter in the record. Resolve delivery at trusted dispatch under the round authority. If a report was saved for a now-stopped owner but delivery remains pending, carry forward the same private notification and identity to the proven successor. Do not redeliver an acknowledged notice. A successor can read the saved eligible result even if the original owner received its notice.
- For a pre-upgrade record, let that owner reconcile the exact current legacy attempt against authoritative roster, machine lifecycle and private report/receipt state. An exact later recovery or pending transfer takes its normal path. When report association cannot be established, show the unresolved state. If the exact predecessor is still live, first retain its sources and use an explicit authorized stop of that verifier, then confirm retirement eligibility from authoritative machine evidence. Missing or slow data alone cannot retire an attempt.
- Bind unresolved-report replacement to the current unsealed slot and predecessor with a fresh attempt ID. Take durable custody of existing private captures, report evidence and other bound sources, or keep their source locations under a durable cleanup hold, before stopping or abandoning the predecessor. Include captures on disk without a journal entry. A machine restart or cleanup sweep cannot release that hold before durable custody is confirmed. Record already missing evidence and keep any sources that remain. Preserve normal custody and retention limits once sources are safely retained.
- Save the replacement reservation before calling the machine and fence both matching report selection and competing launches while the start outcome is unknown. An exact original report selected first wins for unresolved-report recovery. A positive exact launch receipt commits the new slot child and retires the predecessor for selection, with journal settlement resumable if interrupted. On an authoritatively refused launch with no machine start, store the attempt's terminal receipt, release its reservation and keep the unresolved predecessor recoverable by a fresh explicit attempt. The machine persists a terminal refusal before telling the hub that no launch was admitted. Refusal after preparation retires the prepared child from machine active-chain checks while preserving its history. An uncertain reply keeps the reservation and resumes by exact attempt. Give the replacement launch a durable machine admission fence and record entry or exit from the guarded launch boundary against its exact instance. After restart a matching pane or durable launch receipt proves admission even if the pane exited. If uncertainty persists through the normal launch budget, the authorized owner can settle the exact attempt by retiring its machine admission before the hub releases the reservation. The retired attempt cannot enter the verifier even if an old launch command reaches tmux later. Fence or close only its exact instance and require a durable machine retirement receipt. An empty pane listing alone is insufficient to declare a launch absent. Keep unresolved state visible if the machine cannot confirm admission or retirement. Preserve every attempt in history and keep the existing replacement path for a selected `VERDICT: BLOCKED` report. This recovery sets no verdict, and a replacement must satisfy the normal verification, coverage and publication gates.

- A replacement can finish before the hub confirms its launch. At durable event intake authenticate and stage that exact child's completion under the saved launch reservation before acknowledgment, with the same report and source evidence and first-completion ordering as any eligible completion. Do not select, register or publish from the staged result while admission remains uncertain. After the positive exact receipt commits the slot, resume the staged completion once without requiring another event. On authoritative refusal or retirement, retain staged evidence privately under the retired attempt and give it no active result or verdict. Serialize settlement and staging against that slot, and keep the scope to this recovery launch path.

### Document Mockups owner recovery

- Add an owner runbook beside this plan and link it from the existing Mockups recovery note. Document the saved resend times, missing source identity, what the owners can match from their own roster and receipts, how to recognize an unresolved pre-upgrade attempt, and the exact authorized replacement steps. If historical authority cannot be proven, document that the authorized active sub-lead can open a fresh round for the current checked revision under the same approved build and run the full eligible cohort there. Leave the historical round, attempts and evidence intact, with no reuse of an old verdict in the new round. Do not stop or retire an inherited session without authorized exact custody and lifecycle evidence. If a source still needs protection or cannot be verified, record that and keep the source with the owning build. Keep the historical cause open and the existing worktree and authorization with the Mockups owners. Update the applicable guide and index, and update the workflow rules that govern verifier replacement.

### Focused validation

- `node test-support/supervised-run.js --timeout-ms 600000 --label verifier-machine -- node --test machine/test/service.test.js machine/test/comparison-runtime.test.js machine/test/comparison-custody.test.js machine/test/comparison-launch.test.js machine/test/comparison-exact-entrypoint.test.js`
- `npm --prefix viewer test -- test/app-comparison-verifier-delivery.test.js test/app-comparison-rounds.test.js test/app-comparison-workflow.test.js test/app-comparison-workflow-integration.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-comparison-fallback.test.js test/protocol-rules.test.js`
- Run the picker on the implementation diff and include its other applicable focused checks.
- In isolated machine fixtures, prove first-binding absence and bound unreadability through restart, correct resumed promotion, another owner's progress, later Stop arrivals through both intake paths, including when the original is staged but has yet to drain, and rejection of a stale, conflicting or suppressed Stop. After restoring the rollout, include a later answer and prove only the original turn supplies a report.
- In isolated hub and machine fixtures, hold transcript I/O while the hub acknowledges the accepted completion. Restart without replay, restore matching evidence and verify one selection, journal record and receipt. Repeat the completion and simulate a lost receipt. Exercise a later completion while original extraction waits. Prove a source with absent or conflicting evidence remains unresolved. Exhaust machine recovery without any accepted completion, interrupt notice delivery, restart and confirm the owner sees one unresolved attempt with no verdict or turn advancement. Make the bound rollout readable after acknowledgment and prove the retained exact evidence recovers the original during the retry window.
- Verify an authorized replacement of an unresolved current attempt with evidence retained, including a restart during admission and both race orderings against late extraction. Verify refusal for an unauthorized caller, wrong or stale binding, sealed round or replay that changes the request, and show replacement still needs normal verification to advance the build. Include a pre-upgrade Mockups-shaped record with a stopped original sub-lead, an active successor, a live predecessor verifier missing source identifiers, and existing captures without a journal entry. Exercise stop and cleanup, a definitive refusal after machine preparation followed by a fresh explicit attempt, and restart after dispatch with a pane that never appears or has already exited. Verify retirement prevents a late command from admitting the old attempt. Test recovered original delivery to the successor and acceptance of the successor verifier’s report in separate cases. Seal and publish a two-slot inherited cohort with an unchanged eligible result from the original starter. Cover both the unchanged selected BLOCKED path and a proven successor retrying an inherited selected BLOCKED report. Drop the replacement’s launch receipt, complete its verifier before the receipt is recovered, restart and verify its staged report becomes the single selected report on positive settlement. Show that confirmed retirement never selects the staged report. Exercise the clean-round fallback with insufficient inherited authority, all normal checks on the fresh round and the historical evidence retained.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-12

**Lanes:** Intent (gpt / gpt-6.2-sol, after two provider errors on the Claude session), Mechanics (gpt / gpt-6.2-sol); cross-family: no.

**Input:** `f5da8bafb8da48be215e317a843fada2149aef8e`. **Outcome:** unclean.

**Changed since prior round:** Initial whole-Spec review.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics and Intent | blocking / major | A later Stop can overtake the original on the machine. | upheld | Reserve before either intake path can forward. Test late Stop arrivals on both. |
| Mechanics and Intent | major | A deferred Stop can expire before the hub has any completion to show. | upheld | Relay a restartable unresolved observation using durable intake. |
| Intent and Mechanics | blocking / major | The Mockups successor cannot recover the original sub-lead's slot or register its replacement's report. | upheld | Bind exact successor authority at both services and validate report acceptance and publication. |
| Mechanics | major | Abandonment and sweeping can remove unjournaled captures. | upheld | Establish private source custody or a durable hold before stop and abandonment. |
| Mechanics | major | A definitive refusal strands a speculative slot child. | upheld | Separate reservation from slot activation and preserve a fresh recovery path after refusal. |
| Mechanics | major | Selection winning all replacements would block the existing BLOCKED retry. | upheld | Limit the rule to unresolved-report recovery. |
| Intent and Mechanics | minor | Focused validation omitted mapped integration and protocol checks. | upheld | Add the named checks and validate the implementation diff with the picker. |

### Round 2 — 2026-12-12

**Lanes:** Intent (claude / claude-opus-5-5), Mechanics (gpt / gpt-6.2-sol); cross-family: yes.

**Input:** `4430e0120`. **Outcome:** unclean.

**Changed since Round 1:** Machine reservation and expiry observation, successor authority, source custody, replacement launch outcomes and focused validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent and Mechanics | major | Exact-slot replacement alone leaves a successor unable to operate or publish the inherited round. | upheld | Cover roster, report access, omission, sealing and the mixed-starter cohort at both services. |
| Intent | major | The authority proof and its writer were unspecified. | upheld | Bind the hub-recorded, machine-corroborated succession link to known stopped predecessor and authorized replacement. |
| Intent | minor | Blank lines split the Decision Log table. | upheld | Keep the Decision Log rows together. |
| Mechanics | major | A direct resend can win before the staged original starts validation. | upheld | Check older exact-launch candidates at shared admission and test the staging window. |
| Mechanics | major | Acknowledging expiry can leave no recovery trigger for the reserved original. | upheld | Retain exact evidence and support bounded recheck after the notice is acknowledged. |
| Mechanics | major | A recovered original can be queued to the stopped starter. | upheld | Resolve one private result notice to the current proven owner and preserve original identity. |
| Mechanics | major | A refused prepared child can still occupy the machine replacement chain. | upheld | Require durable machine refusal settlement before releasing the hub reservation. |
| Mechanics | major | A dispatched attempt without a pane can remain uncertain across restart. | upheld | Preserve positive launch proof and support exact guarded retirement before release. |

### Round 3 — 2026-12-12

**Lanes:** Intent (claude / claude-opus-5-5), Mechanics (gpt / gpt-6.2-sol); cross-family: yes.

**Input:** `02ef2a35d8f857bddd5de53006ce83afabf93842`. **Outcome:** unclean.

**Changed since Round 2:** Shared staging order, retained exact-turn lookup after expiry notice, proven succession and inherited cohort operations, original report routing, and guarded launch settlement.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent and Mechanics | minor | A blank line before D10 splits the Decision Log. | upheld | Keep the Decision Log rows in one table. |
| Intent | minor | A fresh round uses less successor machinery when inheritance cannot be proven. | upheld | Retain exact inheritance when proven so already valid results can be kept. Use a fresh round as the fallback and rerun the eligible cohort. |
| Intent | minor | The runbook did not cover incomplete upgrade-era authority evidence. | upheld | Document the fresh-round fallback and evidence handling. |
| Mechanics | major | A successor cannot retry an inherited selected BLOCKED report. | upheld | Permit the exact existing blocked-result operation under the same trusted round grant. |
| Mechanics | major | A fast replacement may complete before the hub can prove launch. | upheld | Stage its exact authenticated completion durably and resume only on positive settlement. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| Durable completion intake and independent selected-report transfer | pre-existing | Parent merge `3d1468b56`; `MAP.md` documents the state and transfer entry points. Verify the new behavior through both. | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- Review check-in pending after round 3. Intent: confirm whether to continue review of the saved recovery and replacement plan, or discuss the approach.
- Review check-in card after round 3: e5281fa4-94e8-442d-b64a-dad5d0c531eb.
- Recovery approach question for the round 3 check-in: 7af82602-0740-4ed9-88b8-5d7c032c4f11.
