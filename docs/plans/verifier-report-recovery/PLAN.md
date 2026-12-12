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

## Spec

### Keep the original completion

- For legacy Codex planned comparison verifiers, handle both a rollout absent at valid first binding and an unreadable or empty rollout after established binding. After current session, startup marker where required, pane, suppression and archive checks, preserve the original Stop in the existing durable raw-event spool before acknowledging custody. Freeze its original session and launch identity, pane, claimed Codex thread/source evidence, observation boundary and delivery ID. Revalidate the exact binding and turn at promotion. A conflicting, stale or suppressed Stop cannot complete the turn. Keep prompt and archive fences, bound retry and retention, and let other owners drain while this Stop waits.
- Reserve the first eligible Stop durably at machine custody, keyed to the exact verifier launch and comparison attempt. Serialize admission across direct and raw-spooled arrivals, using the same reservation after restart. A later Stop or resend for that attempt cannot publish a competing report while the first reservation is pending or substitute its turn after it settles. Deduplicate the same delivery. Other verifiers continue independently. Proving the first Stop invalid releases its claim through the same durable admission rules, without accepting the invalid Stop.
- On machine retry exhaustion, persist a separate unresolved observation for the reserved attempt before releasing raw-spool custody. Relay it with an idempotent delivery identity through durable intake and retain the evidence while acknowledgment is missing. The hub records it against the exact active attempt, even if no completion was accepted. This authenticated observation has no report body, verdict, or authority to finish the turn. Ignore stale notices for a superseded attempt or one with a selected report. Keep subsequent exact recovery subject to the original reservation and replacement guards.
- On the hub, use the parent durable event intake. When the event already carries a report that meets the existing acceptance rules, select locally. Otherwise atomically save the pending extraction and accepted completion before acknowledgment, with the original verifier, run, approval, revision, round, slot, completion identity and source evidence. Let bounded background work survive restart without a new hook and without blocking other threads. Preserve the first eligible completion while it is pending. Keep selection and transfer as distinct saved steps. Give the ordinary report follow-up a reusable private lookup contract and work identity. Scope enablement in this change to legacy Codex comparison verifiers and keep one reservation per original attempt.

### Match and deliver the report once

- Resolve a read against the exact verifier and its original turn by provider turn ID or independently proven source boundaries. Resolve raw rollout offsets at the machine, where complete source records can be checked before redaction and deduplication. Use the existing authenticated machine channel and keep report text and source evidence private. A later answer, incomplete span, conflicting association or source without the required proof cannot supply the original report.
- Reuse the comparison acceptance guards and idempotent registration. On a match, let only the original active attempt select the report, then use the existing private journal transfer and matching receipt. Duplicate Stops, delayed receipts and service restarts cannot create a second selection or delivery.

### Show an unresolved report and allow authorized replacement

- When bounded recovery cannot establish the report, expose a durable unresolved state on the affected verification attempt using existing comparison status. Give the owning build's active sub-lead enough information in its comparison roster to identify the exact round, slot and verifier to recover, with a safe reason. Report bodies and private source evidence stay in their existing custody. Preserve the unresolved attempt across restart and display its relationship to a replacement in the roster.
- Reuse explicit comparison replacement for the authorized active build sub-lead. Support the original round owner and its verified build successor. Persist successor authority bound to the exact predecessor starter and instance, inherited build, machine, round, approval and revision, and validate it at both hub and machine. Keep historical starter and child identities. Extend only the exact inherited slot's replacement chain and allow the replacement's report and publication checks to follow that chain. Refuse a missing, ambiguous or unrelated succession link.
- For a pre-upgrade record, let that owner reconcile the exact current legacy attempt against authoritative roster, machine lifecycle and private report/receipt state. An exact later recovery or pending transfer takes its normal path. When report association cannot be established, show the unresolved state. If the exact predecessor is still live, first retain its sources and use an explicit authorized stop of that verifier, then confirm retirement eligibility from authoritative machine evidence. Missing or slow data alone cannot retire an attempt.
- Bind unresolved-report replacement to the current unsealed slot and predecessor with a fresh attempt ID. Take durable custody of existing private captures, report evidence and other bound sources, or keep their source locations under a durable cleanup hold, before stopping or abandoning the predecessor. Include captures on disk without a journal entry. A machine restart or cleanup sweep cannot release that hold before durable custody is confirmed. Record already missing evidence and keep any sources that remain. Preserve normal custody and retention limits once sources are safely retained.
- Save the replacement reservation before calling the machine and fence both matching report selection and competing launches while the start outcome is unknown. An exact original report selected first wins for unresolved-report recovery. A positive exact launch receipt commits the new slot child and retires the predecessor for selection, with journal settlement resumable if interrupted. On an authoritatively refused launch with no machine start, store the attempt's terminal receipt, release its reservation and keep the unresolved predecessor recoverable by a fresh explicit attempt. An uncertain reply keeps the reservation and resumes by exact attempt. Preserve every attempt in history and keep the existing replacement path for a selected `VERDICT: BLOCKED` report. This recovery sets no verdict, and a replacement must satisfy the normal verification, coverage and publication gates.

### Document Mockups owner recovery

- Add an owner runbook beside this plan and link it from the existing Mockups recovery note. Document the saved resend times, missing source identity, what the owners can match from their own roster and receipts, how to recognize an unresolved pre-upgrade attempt, and the exact authorized replacement steps. Keep the historical cause open and the existing worktree and authorization with the Mockups owners. Update the applicable guide and index, and update the workflow rules that govern verifier replacement.

### Focused validation

- `node test-support/supervised-run.js --timeout-ms 600000 --label verifier-machine -- node --test machine/test/service.test.js machine/test/comparison-runtime.test.js machine/test/comparison-custody.test.js machine/test/comparison-launch.test.js machine/test/comparison-exact-entrypoint.test.js`
- `npm --prefix viewer test -- test/app-comparison-verifier-delivery.test.js test/app-comparison-rounds.test.js test/app-comparison-workflow.test.js test/app-comparison-workflow-integration.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-comparison-fallback.test.js test/protocol-rules.test.js`
- Run the picker on the implementation diff and include its other applicable focused checks.
- In isolated machine fixtures, prove first-binding absence and bound unreadability through restart, correct resumed promotion, another owner's progress, later Stop arrivals through both intake paths during the original reservation, and rejection of a stale, conflicting or suppressed Stop. After restoring the rollout, include a later answer and prove only the original turn supplies a report.
- In isolated hub and machine fixtures, hold transcript I/O while the hub acknowledges the accepted completion. Restart without replay, restore matching evidence and verify one selection, journal record and receipt. Repeat the completion and simulate a lost receipt. Exercise a later completion while original extraction waits. Prove a source with absent or conflicting evidence remains unresolved. Exhaust machine recovery without any accepted completion, interrupt notice delivery, restart and confirm the owner sees one unresolved attempt with no verdict or turn advancement.
- Verify an authorized replacement of an unresolved current attempt with evidence retained, including a restart during admission and both race orderings against late extraction. Verify refusal for an unauthorized caller, wrong or stale binding, sealed round or replay that changes the request, and show replacement still needs normal verification to advance the build. Include a pre-upgrade Mockups-shaped record with a stopped original sub-lead, an active successor, a live predecessor verifier missing source identifiers, and existing captures without a journal entry. Exercise stop and cleanup, a definitive launch refusal followed by a fresh explicit attempt, acceptance of the successor verifier’s report, and publication with the normal cohort. Cover the unchanged replacement of a selected BLOCKED report.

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

**Input:** `4430e0120`. **State:** reserved.

**Changed since Round 1:** Machine reservation and expiry observation, successor authority, source custody, replacement launch outcomes and focused validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| Durable completion intake and independent selected-report transfer | pre-existing | Parent merge `3d1468b56`; `MAP.md` documents the state and transfer entry points. Verify the new behavior through both. | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
