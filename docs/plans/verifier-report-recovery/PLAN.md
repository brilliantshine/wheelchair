---
slug: verifier-report-recovery
status: verifying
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
| D17 | Start a fresh verification round when the build owner changed and the original report remains unresolved (question card 7af82602-0740-4ed9-88b8-5d7c032c4f11, round 3). | Collin chose to rerun the eligible cohort under current authority and preserve the earlier evidence. This supersedes D8, D11, D13 and D15 for handoffs. | user |
| D18 | Give the same-build active owner exact historical reconciliation and preservation, with no inherited round mutation. | The Mockups predecessor cannot request reconciliation and the successor must be able to identify the unresolved attempt. | review-round-4 |
| D19 | Keep historical report registration private and separate from active round cleanup and publication. | A proven original can still reach its original journal after the fresh cohort opens. | review-round-4 |
| D20 | Confirm exact machine-side stop before starting a fresh round or replacing a still-live verifier. | A generic stop acknowledgment can be returned while the old pane is still live. | review-round-5 |
| D21 | Give a proven original completion priority over its unresolved observation during launch settlement. | Either event can arrive first while the replacement launch receipt is missing. | review-round-5 |
| D22 | Bind private historical delivery to reconciliation, independent of any fresh round. | A proven original can resolve the report before the current owner needs to rerun checks. | review-round-6 |
| D23 | Reconcile the full original submission identity before changing a private notice's recipient. | A lost acknowledgment must not create a duplicate on the successor's session. | review-round-6 |
| D24 | Talk about historical report delivery before continuing review (check-in card 3eda716d-dcfd-4a8f-bbd9-03c1115d6437, round 6). | Pending follow-up decision: whether the active owner should open one saved private result or receive it as a private session notice. | user |
| D25 | Open recovered historical reports from build status (question card 4b2f3d08-987b-43b2-8549-780112ee6d40, round 6). | Collin chose one saved private result available to the active owner across handoffs. This supersedes session notice routing in D22 and D23. | user |
| D26 | Decide historical routing at report settlement for automatic and explicit recovery. | A report can be recovered after the round owner stops and before its successor requests reconciliation. | review-round-7 |
| D27 | Treat any non-live round starter as historical and let a successor read an already accepted result. | Crash and handoff timing must not hide one recovered result or create another. | review-round-8 |
| D28 | Move the final reviewed candidate to build approval (question card 9c52370a-0051-4bf7-a7fa-bf4e0eea8ad7). | Collin accepted Spec revision `db572c15037b8cdadafa48df3f0a3e2b22ff5d52` with checks C1 and C2 carried into implementation verification. | user |

## Spec

```mermaid
flowchart TD
  saved["Save the original verifier completion"] --> match{"Can the report be tied to that turn?"}
  match -- "Exact match" --> deliver["Save one report and its receipt for the original round"]
  match -- "Match unproven" --> unresolved["Show what is unresolved and protect the evidence"]
  unresolved --> owner{"Did the current owner open the round?"}
  owner -- "Same owner" --> replace["Replace the missing check in its slot"]
  owner -- "New owner" --> fresh["Run the full set of checks in a fresh round"]
  replace --> verify["Apply the normal verification gates"]
  fresh --> verify
  deliver --> verify
```

### Keep the original completion

- For legacy Codex planned comparison verifiers, handle both a rollout absent at valid first binding and an unreadable or empty rollout after established binding. After current session, startup marker where required, pane, suppression and archive checks, preserve the original Stop in the existing durable raw-event spool before acknowledging custody. Freeze its original session and launch identity, pane, claimed Codex thread/source evidence, observation boundary and delivery ID. Revalidate the exact binding and turn at promotion. A conflicting, stale or suppressed Stop cannot complete the turn. Keep prompt and archive fences, bound retry and retention, and let other owners drain while this Stop waits.
- Reserve the first eligible Stop durably at machine custody, keyed to the exact verifier launch and comparison attempt. Route both arrivals through one per-attempt admission. Before a direct hook can claim the attempt, consider older durable staged Stops for the same exact launch in staging order, even when they have not started validation. Validate those entries under the same admission guard and use the same reservation after restart. An invalid older entry cannot claim priority. Use the staging receipt and stable delivery identity to order and deduplicate, without consulting a transcript for a later candidate first. A later Stop or resend for that attempt cannot publish a competing report while the first reservation is pending or substitute its turn after it settles. Deduplicate the same delivery. Other verifiers continue independently. Proving the first Stop invalid releases its claim through the same durable admission rules, without accepting the invalid Stop.
- On machine retry exhaustion, persist a separate unresolved observation for the reserved attempt before releasing raw-spool custody. Relay it with an idempotent delivery identity through durable intake and retain the evidence while acknowledgment is missing. The hub records it against the exact active attempt, even if no completion was accepted. This authenticated observation has no report body, verdict, or authority to finish the turn. Ignore stale notices for a superseded attempt or one with a selected report. Notice acknowledgment settles transfer only. Keep the original delivery ID, launch and pane identity, source identity and turn boundary in private durable state on the machine for 24 hours after exhaustion or until normal archive cleanup. While retained, a bounded background recheck when the bound source becomes readable, or an explicit reconciliation by the authorized active owner of the same approved build, may resume only the reserved original lookup. Recheck the original reservation and replacement guards. At retention expiry, leave the unresolved status and its safe reason visible and keep replacement available. A later resend cannot claim the reserved turn.
- On the hub, use the parent durable event intake. When the event already carries a report that meets the existing acceptance rules, select locally. Otherwise atomically save the pending extraction and accepted completion before acknowledgment, with the original verifier, run, approval, revision, round, slot, completion identity and source evidence. Let bounded background work survive restart without a new hook and without blocking other threads. Preserve the first eligible completion while it is pending. Keep selection and transfer as distinct saved steps. Give the ordinary report follow-up a reusable private lookup contract and work identity. Scope enablement in this change to legacy Codex comparison verifiers and keep one reservation per original attempt.

### Match and deliver the report once

- Resolve a read against the exact verifier and its original turn by provider turn ID or independently proven source boundaries. Resolve raw rollout offsets at the machine, where complete source records can be checked before redaction and deduplication. Use the existing authenticated machine channel and keep report text and source evidence private. A later answer, incomplete span, conflicting association or source without the required proof cannot supply the original report.
- Reuse the comparison acceptance guards and idempotent registration. On a match, let only the original active attempt select the report, then use the existing private journal transfer and matching receipt. Duplicate Stops, delayed receipts and service restarts cannot create a second selection or delivery.

### Show an unresolved report and allow authorized replacement

- When bounded recovery cannot establish the report, expose a durable unresolved state in existing comparison status. Give the active sub-lead for the same approved build a safe reason and the machine, round, slot and attempt identifiers needed to reconcile it. For an earlier owner’s round, expose this build-scoped status and evidence disposition. The authorized active owner can open the exact recovered result from that status as described below. Keep existing authority for browsing private reports, roster mutation, omission, sealing and publication.
- For older records, the authenticated active sub-lead of the same run, approval and machine can request exact historical reconciliation when the original round starter is no longer live or no longer owns the build. Reuse active-build authorization, then bind the request to the exact historical round, revision, slot and attempt against stored hub roster and machine lifecycle and private report/receipt evidence. This operation exposes safe status and makes reconciliation restartable. Historical reconciliation grants no general private report access or roster mutation. If reconciliation proves the report, or finds its pending transfer, settle the original report and update its recovery status without waiting for a fresh round. If association still cannot be established, record the unresolved attempt. Missing or slow data alone cannot retire it.
- Before replacement or an intentional fresh round for an unresolved report, the machine takes durable private custody of the exact earlier attempt's existing captures, report evidence and other bound sources, or durably holds those locations against cleanup until its custody is confirmed. Include captures without a journal entry. Check the trusted machine, run, approval, revision, round, slot and attempt identities. Use the same exact historical binding for the preservation request. The new recovery operations grant no session stop or retirement rights. After custody is confirmed, the current owner uses existing session-stop authority for a still-live historical verifier. Under machine session and launch guards, bind the stop to the exact thread, round, attempt, launch instance and pane. Persist a matching stop confirmation only after a fresh successful machine observation proves that instance no longer has a running pane and a deferred launch cannot still start it. Reconcile a lost reply against that saved confirmation. Keep the recovery pending when the listing fails, the pane remains live or launch state is unknown. A generic stop acknowledgment or a hub status of stopped is insufficient to open the fresh round or replace that verifier. Keep the original recovery reservation available for its bounded retry. Confirm Archive checks the custody hold independently before removing checkout, upload and screen source locations. Record already missing evidence and preserve the sources that remain. A service restart cannot drop a pending hold. Resume normal retention after custody is confirmed.
- When the current active sub-lead opened the unresolved round, use explicit comparison replacement for its exact current predecessor in the same unsealed slot. Use a fresh attempt ID. If the earlier verifier is still live, confirm custody first, then require an authorized exact stop and confirmed retirement eligibility.
- When the current active sub-lead did not open the unresolved round, use the existing round-open authorization and a fresh round ID for the current checked revision of the same approved build. Rerun the eligible cohort under its own roster and publication gates. Leave the earlier round and attempts in history. Before opening the fresh round, persist the original unresolved or pending registration as historical recovery work. The prior attempt is ineligible for active selection, omission, checkpoint and publication in the new round. An already selected report with an outstanding receipt and an exact report proved later both settle in the original round through an idempotent history-only journal registration. Keep the exact historical child, first completion and result identity under normal authority, including the latest-child and omission constraints of the original slot. Keep retries for that saved registration out of automatic abandonment, and allow exact historical intake even if ordinary cleanup already retired that attempt. Reuse an existing matching receipt and never create a second result. History-only evidence is private and cannot satisfy any active cohort.
- At report settlement, load the authoritative round starter and current build under the same coordination as result selection. Apply this rule to every recovery entry point, including inline report evidence, background exact-turn extraction and explicit reconciliation. If the original starter is no longer live or no longer owns the build, settle the result as historical regardless of whether a successor exists, has requested work or has opened a fresh round. Treat an ended or replaced starter the same as one that was explicitly stopped. Do not enqueue an ordinary result to an inactive starter. Classify a still-pending selected registration under the same rule at receipt settlement, preserving its result identity; an already accepted result remains the single record. In historical build status, expose that same accepted result to the active authorized owner when the original starter is no longer live or no longer owns the build, even if the former owner exited before reading its queued result. The historical view uses journal acceptance and current authority. It does not depend on that queue’s acknowledgment or create a new result or notice. Historical recovery writes one private result and journal receipt under the original verifier, turn and round. Once the receipt is accepted, existing comparison build status shows the recovered state and a handle for the exact saved report. An authenticated active sub-lead can open that report only from the same current approved build, run and machine, after exact checks against the historical round, slot, attempt and result. Reuse existing file and report privacy handling. Pending registration shows its status without an available report handle. Keep text, source paths and handles out of public chat and diagnostics. Repeated authorized opens read the same result without creating a second report, receipt or notification. A later build owner uses the same status and access checks. Historical recovery queues no session notice. Live same-owner report delivery keeps its existing path, and previously acknowledged reports keep their existing delivery record.
- Save the replacement reservation before calling the machine and fence both matching report selection and competing launches while the start outcome is unknown. An exact original report selected first wins for unresolved-report recovery. A positive exact launch receipt commits the new slot child and retires the predecessor for selection, with journal settlement resumable if interrupted. On an authoritatively refused launch with no machine start, store the attempt's terminal receipt, release its reservation and keep the unresolved predecessor recoverable by a fresh explicit attempt. The machine persists a terminal refusal before telling the hub that no launch was admitted. Refusal after preparation retires the prepared child from machine active-chain checks while preserving its history. An uncertain reply keeps the reservation and resumes by exact attempt. Give the replacement launch a durable machine admission fence and record entry or exit from the guarded launch boundary against its exact instance. After restart a matching pane or durable launch receipt proves admission even if the pane exited. If uncertainty persists through the normal launch budget, the authorized owner can settle the exact attempt by retiring its machine admission before the hub releases the reservation. The retired attempt cannot enter the verifier even if an old launch command reaches tmux later. Fence or close only its exact instance and require a durable machine retirement receipt. An empty pane listing alone is insufficient to declare a launch absent. Keep unresolved state visible if the machine cannot confirm admission or retirement. Preserve every attempt in history and keep the existing replacement path for a selected `VERDICT: BLOCKED` report. This recovery sets no verdict, and a replacement must satisfy the normal verification, coverage and publication gates.
- A replacement can finish or exhaust machine recovery before the hub confirms its launch. At durable event intake authenticate and stage that exact child’s completion or unresolved observation under the saved launch reservation before acknowledgment, with the same original evidence and first-completion ordering used for active attempts. Persist the completion and unresolved observation independently when both arrive, regardless of order. An unresolved observation has no verdict or turn-ending effect. While admission remains uncertain, neither event affects the slot. After the positive receipt commits the slot, reconcile both under the original completion identity. A proven completion takes precedence in either order and clears or prevents the corresponding unresolved status. If exact report recovery is still unproven, keep the safe unresolved status and the pending original lookup where applicable. Subsequently proving the original report follows the same selection guard. Do not require either event to arrive again. On authoritative refusal or retirement, retain staged evidence privately under the retired attempt and give it no active result or verdict. Serialize settlement and staging against that slot, and keep the scope to this recovery launch path.

### Document Mockups owner recovery

- Add an owner runbook beside this plan and link it from the existing Mockups recovery note. Document the saved resend times, missing source identity, exact roster and receipt checks, and how to reconcile and protect the earlier attempt's evidence. For the Mockups handoff, document the current owner’s authorized reconciliation and custody checks, existing exact stop for a still-live original verifier after custody, and fresh round at the current revision for the full eligible cohort. The current owner sees resolution and receipt status and can open the exact private report from build status. That report can inform the fresh check but remains outside its cohort. For the original owner, document same-slot replacement and exact launch reconciliation. Keep the historical cause open and the existing worktree and authorization with the Mockups owners. Update the applicable guide and index. Document both authorized unresolved-report replacement paths in the canonical verifier workflow alongside the selected BLOCKED retry. In that workflow, check build status when resuming verification and before sealing a fresh round, with a pointer to the saved private report and the rule that its verdict cannot count for the fresh cohort.

### Focused validation

- `node test-support/supervised-run.js --timeout-ms 600000 --label verifier-machine -- node --test machine/test/service.test.js machine/test/comparison-runtime.test.js machine/test/comparison-custody.test.js machine/test/comparison-launch.test.js machine/test/comparison-exact-entrypoint.test.js`
- `npm --prefix viewer test -- test/app-comparison-verifier-delivery.test.js test/app-comparison-rounds.test.js test/app-comparison-workflow.test.js test/app-comparison-workflow-integration.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-comparison-fallback.test.js test/protocol-rules.test.js`
- Run the picker on the implementation diff and include its other applicable focused checks.
- In isolated machine fixtures, prove first-binding absence and bound unreadability through restart, correct resumed promotion, another owner's progress, later Stop arrivals through both intake paths, including when the original is staged but has yet to drain, and rejection of a stale, conflicting or suppressed Stop. After restoring the rollout, include a later answer and prove only the original turn supplies a report.
- In isolated hub and machine fixtures, hold transcript I/O while the hub acknowledges the accepted completion. Restart without replay, restore matching evidence and verify one selection, journal record and receipt. Repeat the completion and simulate a lost receipt. Exercise a later completion while original extraction waits. Prove a source with absent or conflicting evidence remains unresolved. Exhaust machine recovery without any accepted completion, interrupt notice delivery, restart and confirm the owner sees one unresolved attempt with no verdict or turn advancement. Make the bound rollout readable after acknowledgment and prove the retained exact evidence recovers the original during the retry window.
- Verify same-owner replacement with evidence retained, a restart during admission, both race orderings against late extraction, and refusal for unauthorized, stale, sealed or changed requests. Exercise exact stop and cleanup, definitive refusal after machine preparation followed by a fresh attempt, and restart after dispatch with a pane that never appears or has already exited. Verify retirement prevents late admission. Drop the launch receipt, complete the replacement and restart before the receipt is recovered. Show one selection on positive settlement and no selection on confirmed retirement. Separately stage an unresolved observation before the receipt and verify one unresolved status on positive settlement, with no verdict or turn advancement. Deliver the observation and exact recovered completion in both orders before launch receipt, restarting between them. Confirm completion wins without a duplicate report or a late unresolved downgrade. No staged event from a retired child activates a slot. Exercise the existing selected BLOCKED retry.
- Use a Mockups-shaped pre-upgrade fixture with a stopped original sub-lead, an active successor, a live historical verifier whose source identifiers are missing, and existing captures without a journal entry. Verify same-build reconciliation, status and custody requests from the successor without a succession grant. Restore the historical source after the original sub-lead stops. Verify automatic recovery with no explicit reconciliation and no fresh round, using the same saved result and status contract as explicit reconciliation. Include a crash where the starter is ended and no successor exists until after recovery. Verify the later authorized owner can open the saved result. Delay its journal receipt and confirm status shows pending, then restore the receipt and open the exact saved private report. Restart both services, change the active owner, and open the same result again. In a separate case, accept the original journal receipt while the starter is live, stop the starter before its queued result is read, and open that same accepted result as the successor. Prove there is one registration, one journal receipt and no historical session notice. Reject reads from the previous owner, unrelated build, wrong round, slot, attempt or result, and ensure public projections omit private report contents and handles. Verify exact stop after custody, pending recovery when tmux kill fails or liveness cannot be confirmed, refusal for unrelated builds and inherited-round mutation, and a fresh current-revision round using the existing authorization. Publish only the fresh cohort after all normal checks. Keep historical captures and roster through restart and cleanup. Exercise automatic cleanup before or during historical report registration. The recovered report remains available from historical status and cannot be counted in the fresh cohort.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | Confirm Archive while custody is pending for an unjournaled historical capture and restart. The original source stays protected until custody is confirmed, including captures under uploads or screens. | 4 |
| C2 | Open the fresh round while the original report is unresolved, retire the old attempt through ordinary cleanup, then restore the original source. Build status shows exactly one private report with a matching journal receipt in the historical round. The fresh cohort remains unchanged. | 8 |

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

### Round 4 — 2026-12-12

**Lanes:** Intent (claude / claude-opus-5-5), Mechanics (gpt / gpt-6.2-sol); cross-family: yes.

**Input:** `c7a2134d294d1f456b5e4a4964a5bbad7be13ed0`. **Outcome:** unclean.

**Changed since Round 3:** After a handoff, the current owner protects historical evidence and verifies a fresh cohort under existing authority. Same-owner replacement retains launch staging and normal BLOCKED retry. The plan includes the Mockups runbook path and focused validation for both cases.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | The successor has no defined authority to reconcile the pre-upgrade attempt. | upheld | Give the existing authorized active build owner the exact historical reconciliation operation. |
| Intent | minor | A fresh round could also replace a same-owner slot retry. | declined | D17 settled the handoff case. Keep the same-owner slot operation so unrelated valid checks need not rerun. |
| Intent | minor | Live historical verifiers have no documented stop path. | upheld | Use the existing stop authority after durable custody, then confirm the exact session. |
| Intent | minor | The runbook does not explain access to recovered historical content. | upheld | Document the status and receipt visible to the current owner and the original private access boundary. |
| Mechanics | major | Retirement cleanup can drop a proven historical report before receipt. | upheld | Save history-only registration and isolate it from ordinary cleanup and cohort eligibility. |
| Mechanics | major | An early replacement unresolved observation can disappear while launch is unsettled. | upheld | Stage it with the exact reservation and apply it on positive settlement. |
| Mechanics | minor | Archive's independent cleanup paths need a custody test. | check-once-built | Check C1 covers Archive and restart during private capture custody. |

### Round 5 — 2026-12-12

**Lanes:** Intent (claude / claude-opus-5-5), Mechanics (gpt / gpt-6.2-sol); cross-family: yes.

**Input:** `91639f31449e74dc9e4b45ee622f357793aa9a8b`. **Outcome:** unclean.

**Changed since Round 4:** Same-build historical reconciliation, exact stop after custody, historical-only journal receipt and cleanup, early replacement unresolved observation and confirm-archive custody check.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | A proven historical report can be sent to a stopped owner alone. | upheld | Route one private result notice to the exact active build owner. Keep the original report, attempt and cohort identity. |
| Mechanics | major | Generic stop acknowledgment may leave the historical pane alive. | upheld | Require machine-side proof and a durable matching confirmation before replacement or the fresh round. |
| Mechanics | major | The unresolved observation can displace an exact completion during launch settlement. | upheld | Persist both and give the proven original priority in either arrival order across restart. |

### Round 6 — 2026-12-12

**Lanes:** Intent (claude / claude-opus-5-5), Mechanics (gpt / gpt-6.2-sol); cross-family: yes.

**Input:** `1c46a6438e0eb9e1d7b7e060ee5e3b4ffc948f89`. **Outcome:** unclean.

**Changed since Round 5:** Exact machine stop confirmation, recovery event precedence, and one private historical result notice to the active owner.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Access wording still excludes the newly scoped private notice. | upheld | Name the single exception and preserve the general historical access rules. |
| Mechanics | major | Historical reconciliation can find the report before a fresh round exists and route it to the stopped owner. | upheld | Apply the active-owner notice rule during reconciliation, independent of fresh round creation. |
| Mechanics | minor | Recipient-scoped deduplication cannot settle an acknowledgment lost at handoff. | upheld | Preserve exact recipient and submission identity, reconcile before rerouting, and test accepted, no-effect and unknown outcomes. |

### Round 7 — 2026-12-12

**Lanes:** Intent (claude / claude-opus-5-5), Mechanics (gpt / gpt-6.2-sol); cross-family: yes.

**Input:** `6abeb896a2b0b46f5043484254014e1b85873583`. **Outcome:** unclean.

**Changed since Round 6:** Build status opens one authorized private historical result after journal receipt. Historical reconciliation and exact reads work independently of a fresh round and require no session notification.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | A background recovery can go unread if the owner does not check status. | upheld | Require the owner to check status on resuming verification and before sealing a fresh round. |
| Intent | minor | The historical fixture repeats an open-from-status assertion. | upheld | Keep one assertion and retain the historical cohort exclusion check. |
| Mechanics | major | Automatic recovery after a handoff can select the original but send it to the stopped starter. | upheld | Use the historical result route on each settlement path and test background recovery before reconciliation and fresh round creation. |

### Round 8 — 2026-12-12

**Lanes:** Intent (claude / claude-opus-5-5), Mechanics (gpt / gpt-6.2-sol); cross-family: yes.

**Input:** `44598c6f43b012b12842111096e58177a1ab82f5`. **Outcome:** unclean.

**Changed since Round 7:** Route automatic and explicit recovery by authoritative round ownership at settlement. Require build status checks on resume and before sealing the fresh round.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A crashed starter is ended, so a stopped-only rule can strand the report. | upheld | Use authoritative liveness and ownership, including recovery before a new owner exists. |
| Mechanics | major | A saved result may still be queued unread when the original owner exits. | upheld | Expose the same accepted result to the successor from build status, regardless of the old queue. |
| Mechanics | minor | The canonical verifier workflow omits the unresolved replacement paths. | upheld | Document same-owner replacement and the fresh round after handoff in the role rules. |
| Mechanics | minor | Late recovery following fresh round and cleanup needs a dedicated fixture. | check-once-built | Carry C2 with the original receipt and fresh cohort assertions. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| Durable completion intake and independent selected-report transfer | pre-existing | Parent merge `3d1468b56`; `MAP.md` documents the state and transfer entry points. Verify the new behavior through both. | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky — Legacy Codex original Stop reservation and exact private report lookup | connectors/codex/, machine/service.js event/lookup paths, machine/lib/verifier-report-lookup.js, machine/test/service.test.js, reports/T1.md | Heavy (gpt / gpt-6.2-sol) | `wc-bec032e67c26-worker-12` | Spec machine command | done |
| T2 | tricky — Durable completion intake and private report work scheduler | viewer/app event intake and report work, verifier-delivery fixture, reports/T2.md | Standard xhigh (gpt / gpt-6.1-terra) | `wc-bec032e67c26-worker-5` | Spec viewer command | done |
| T3 | tricky — Mockups owner runbook, guide and canonical verification workflow | protocol/app/sub-lead.md, docs/guide/, parent recovery note, owner runbook, reports/T3.md | Standard (gpt / gpt-6.1-terra) | `wc-bec032e67c26-worker-3` | protocol-rules and git diff --check | done |
| T4 | tricky — Historical capture custody and Confirm Archive across restart, including C1 | machine archive/custody libraries and comparison-custody or exact-entrypoint tests, reports/T4.md | Standard xhigh (gpt / gpt-6.1-terra) | `wc-bec032e67c26-worker-10` | Spec machine command and C1 | done |
| T5 | tricky — Exact machine stop and durable replacement admission/refusal/retirement | machine/lib/verifier-replacement.js, comparison-launch fixture, reports/T5.md | Standard xhigh (gpt / gpt-6.1-terra) | `wc-bec032e67c26-worker-14` | Spec machine command | done |
| T6 | tricky — Historical reconciliation, private status/open and journal settlement, including C2 | viewer historical result/round workflow and comparison fixtures, reports/T6.md | Standard xhigh (gpt / gpt-6.1-terra) | `wc-bec032e67c26-worker-11` | Spec viewer command and C2 | done |
| T7 | tricky — Reserved same-owner replacement, early evidence and launch settlement | viewer/app/comparison-replacement.js and launch-admission.js, launch integration fixture, reports/T7.md | Standard xhigh (gpt / gpt-6.1-terra) | `wc-bec032e67c26-worker-13` | Spec viewer command | done |
| T8 | tricky — Retain original Stop custody while its verifier exits or pauses | machine/service.js, machine/test/service.test.js, reports/T8.md | Sub-lead (gpt / gpt-6.2-sol) | `wc-bec032e67c26-sub-lead` | Spec machine command and targeted regression | done |
| T9 | small — Scope private lookup eligibility before connector dispatch | viewer/app/report-lookup.js, reports/T9.md | Sub-lead (gpt / gpt-6.2-sol) | `wc-bec032e67c26-sub-lead` | Activity and Codex missed-turn tests, Spec commands and C1/C2 | done |
| T10 | small — Preserve ordinary receipt timing and authenticate recovery at intake | viewer/app/hub.js, viewer/app/routes.js, viewer/app/sessions.js, reports/T10.md | Sub-lead (gpt / gpt-6.2-sol) | `wc-bec032e67c26-sub-lead` | Hub receipt timing, private launch intake, Spec commands and C1/C2 | done |

## Log

- Review check-in pending after round 3. Intent: confirm whether to continue review of the saved recovery and replacement plan, or discuss the approach.
- Review check-in card after round 3: e5281fa4-94e8-442d-b64a-dad5d0c531eb.
- Recovery approach question for the round 3 check-in: 7af82602-0740-4ed9-88b8-5d7c032c4f11.

- Review check-in pending after round 6. Intent: confirm further review of private report delivery through an owner handoff, or discuss the scope.
- Review check-in card after round 6: 3eda716d-dcfd-4a8f-bbd9-03c1115d6437.
- Historical delivery question for the round 6 check-in: 4b2f3d08-987b-43b2-8549-780112ee6d40.
- Final review candidate after round 8: `db572c15037b8cdadafa48df3f0a3e2b22ff5d52`. Scope and expected results are the Spec in that revision. Carry C1 (Archive during capture custody) and C2 (late historical recovery after fresh-round cleanup). Pending capped choice: move to build approval or pause.
- Capped Move to build question 9c52370a-0051-4bf7-a7fa-bf4e0eea8ad7 for candidate db572c15037b8cdadafa48df3f0a3e2b22ff5d52.

- Ready check: Hub and local machine service responded and booted together from canonical commit `3d1468b56d4ab647385bb3dcd81356e73c4acefa`. Codex and Claude are installed, Codex preflight passed, Claude login was active, and no planning assignment is live.
- Intended capped approval candidate: `2b6b1542c83b5067677eebee256591c0587977df`. Final candidate Spec and carried checks C1 and C2, linked to the accepted Move to build choice.
- Build approval card cca0f1cd-284c-4681-851d-b39e6cbba023 for capped candidate 2b6b1542c83b5067677eebee256591c0587977df.
- Build accepted: approval cca0f1cd-284c-4681-851d-b39e6cbba023

- 2026-12-12 — C1 and C2 are integrated checks owned by the sub-lead. T1 supplies the machine Archive/custody fixture and T2 supplies the historical cleanup and fresh cohort fixture. Parent durable intake is present. The ordinary-report follow-up has no matching local or remote branch by thread ID at decomposition; recheck before integration.

- 2026-12-12 — T3 accepted (band: self). Protocol rules rerun passed 78 tests. The owner documentation follows the briefed private CLI; cross-check its commands against integrated code. Empty capture intake was acknowledged.
- 2026-12-12 — Choice: T3, protocol layout: Place the detailed recovery section after existing guidance and link from verification.
- 2026-12-12 — Choice: T3, guide layout: Give recovery its own question and index link.
- 2026-12-12 — T1 initial attempt returned no implementation in 3a236a000. T2 initial attempt 581310cb8 added only machine-sender authentication and remained incomplete. Reduced the retry scope to original source work at T1 and durable report intake at T2, while isolating custody, exact stop and launch receipts, historical access, and replacement admission as T4–T7. First escalation uses Standard with xhigh effort. The focused baseline passes do not cover recovery or C1/C2.

- 2026-12-12 — T4 and T6 supply the custody and historical recovery fixtures for C1 and C2. The sub-lead owns shared adapter wiring and integrated checks. T5 and T7 have disjoint replacement implementation modules.

- 2026-12-12 — T4 initial attempt returned history-only journal intake and a passing late-receipt fixture, without Archive custody or C1. Narrowed the retry around the durable hold and source copy, preserving the tested journal change.

- 2026-12-12 — T6 initial attempt returned partial historical helpers without CLI, fresh-round guards or transport settlement. Retry keeps its tested result classification work and adds the exact saved-state and CLI operations.

- 2026-12-12 — T1 xhigh retry produced conservative Codex reader fixtures in e6b3b2db1 but no durable source admission or machine wire. Escalated to Heavy with machine hook/spool integration as the concrete remaining work.

- 2026-12-12 — T2 accepted (band: self) for durable hub admission and lookup work at d7a35b97c. Reran the scoped viewer gate, 44 passed. Historical settlement, early launch staging, connector capability scoping and bounded retention continue in integration and do not count as verified here.
- 2026-12-12 — Choice: T2, safe status: Use a fixed safe reason for lookup failures.
- 2026-12-12 — Choice: T2, per-pass work: Rotate at most eight requests per thread with five-second request bounds.
- 2026-12-12 — Choice: T2, original identity: Store launch and turn snapshots alongside the original delivery ID.
- 2026-12-12 — Choice: T2, unresolved observation: Wait for machine completion proof before scheduling lookup from an observation.
- 2026-12-12 — Choice: T2, admission validation: Apply existing verifier selection checks to a cloned thread.
- 2026-12-12 — Choice: T2, later event handling: Ignore another completion while the original owns the attempt.
- 2026-12-12 — Choice: T2, fixtures: Clone saved state for scoped restart tests and mutation-check the retry predicate.
- 2026-12-12 — Choice: T2, thread coordination: Use the same coordinated lock for admission and settlement.

- 2026-12-12 — T5 and T7 produced tested partial guard modules without service integration. T7 can now wire the hub against accepted T2 event code. T5 carries a cross-process admission fence prototyped and exercised by the sub-lead, with service wiring to follow T1.

- 2026-12-12 — T1 accepted (band: self, b2ff948f4). Reran the machine service gate, 245 passed. Exact legacy Stop admission, raw terminal proof, exhaustion and lookup are wired. Integrated the retained lookup with the authenticated build work scheduler so a verified original can settle without a new Stop.
- 2026-12-12 — Choice: T1, reservation order: Order staged raw receipts by timestamp, filesystem modification time and filename. Match bridge source identity before adopting the raw receipt.
- 2026-12-12 — Choice: T1, source proof: Store raw file identity, offsets and digest privately; prefer the exact terminal answer and use the saved startup marker or legacy role prefix.
- 2026-12-12 — Choice: T1, retry bounds: Use a 60-second intake retry budget, 30-second machine sweep and the Spec's 24-hour exhaustion retention.
- 2026-12-12 — T4 accepted (band: self, 7e040ec0c plus integration). Reran the 22-test custody/runtime gate and the real C1 Confirm Archive route with a restarted machine.
- 2026-12-12 — Choice: T4, custody: Use same-attempt private manifests and exact registered source descriptors. Keep provider rollouts outside cleanup roots in their bound account locations. Permit custody while the original pane is live and persist the need for exact stop once observed.
- 2026-12-12 — Choice: T4, historical receipt: Preserve accepted duplicate receipt identity after abandonment. Integration retains original latest-child and omission checks.
- 2026-12-12 — T5 accepted (band: self, 570054e04 plus integration). Reran the 14-test launch gate and passed the authenticated stop, replaced-pane rejection, definitive refusal, fresh attempt and positive receipt restart fixture.
- 2026-12-12 — Choice: T5, dispatch: Use a per-launch immutable filesystem claim inside tmux. A retirement winner fences delayed commands, and a persisted admission remains positive after pane exit.
- 2026-12-12 — T6 accepted (band: self, a07ee8c47 plus integration). Reran the 24-test workflow gate. C2 proved one historical registration and private report in the original round with a matching machine journal receipt and the fresh roster unchanged.
- 2026-12-12 — Choice: T6, ownership: Require a unique active same-build owner for private operations. Fence outstanding replies by the authorized owner, instance, pane generation and exact source binding.
- 2026-12-12 — Choice: T6, exact access: Treat a saved legacy accepted registration as receipt evidence. The private CLI refuses extra flags. Pending responses omit report handles.
- 2026-12-12 — T7 accepted (band: self, e792f4272 plus integration). Reran the 44-test guarded launch gate and passed HTTP staging in both arrival orders and with only an unresolved observation. Integrated terminal retirement and exact receipt pane identity.
- 2026-12-12 — Choice: T7, staging: Save early completion and observation separately under the private slot reservation. Dispatch outside admission coordination, publish the child only on its exact positive receipt, and reconcile old staged evidence without a second launch.
- 2026-12-12 — Integration decisions: Use the existing private session list for recovery status. Use comparison status work owned by the hub and keep the original result out of public projections. Keep the ordinary report stub's enablement out of this build. Origin and local refs still have no branch named for bf57f249f56e, and origin/main's changes since the parent merge are forecast-reserve work.

- 2026-12-12 — Full independent pass 1 found an indefinite reserved Stop after ordinary verifier exit or transient lifecycle changes. Record and fix it under REMEDIATION-1.md before a fresh independent pass.

- 2026-12-12 — The serving hub refused T8 dispatch with `worker task is not active` during verification. The sub-lead took the narrowly scoped fix in the feature worktree, preserving the committed verification state and required independent recheck.

- 2026-12-12 — T8 accepted. The new fixture reproduced raw-spool loss before the fix and passed afterwards through compaction, pane change, stop, service restart, bounded exhaustion and original lookup. The exact Spec machine command passed 283 tests and the carried C1/C2 rerun passed.

- 2026-12-12 — Independent pass 2 accepted the Stop custody repair. Its Full runner found a branch-only regression in ordinary activity turn closure. The serving hub refused T9 dispatch during verification. The sub-lead accepted the scoped guard fix after the activity and verifier-delivery tests and C1/C2 passed. A fresh independent pass and Full run are required.

- 2026-12-12 — Integration overlap check found one shared guide citation with the forecast-reserve changes on `origin/main` at `817b2a06172ddcd3dc5cc12c97fcacbe142345cd`. Merged main at `71806ad0ab522aaa640a87435bde896b99dd2a0c`, keeping both citation updates and the approved Spec. The ordinary report follow-up still has no local or remote ref named for its thread. C1 and C2 passed on the merged tree. The same connector name guard error reproduces on the updated comparison commit and the integrated candidate.

- 2026-12-12 — Independent pass 3 passed on the merge. Its Full runner caught a branch-only ordinary event receipt error. T10 dispatch was refused during verification. The sub-lead restored the original hub event lock and moved named machine authentication into the existing loaded-thread intake for private recovery events. Receipt timing, C1/C2, and the three other observed viewer Node retries passed. The guide citations were remapped again.
