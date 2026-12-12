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

## Spec

### Keep the original completion

- For legacy Codex planned comparison verifiers, handle both a rollout absent at valid first binding and an unreadable or empty rollout after established binding. After current session, startup marker where required, pane, suppression and archive checks, preserve the original Stop in the existing durable raw-event spool before acknowledging custody. Freeze its original session and launch identity, pane, claimed Codex thread/source evidence, observation boundary and delivery ID. Revalidate the exact binding and turn at promotion. A conflicting, stale or suppressed Stop cannot complete the turn. Keep prompt and archive fences, bound retry and retention, and let other owners drain while this Stop waits.
- On the hub, use the parent durable event intake. When the event already carries a report that meets the existing acceptance rules, select locally. Otherwise atomically save the pending extraction and accepted completion before acknowledgment, with the original verifier, run, approval, revision, round, slot, completion identity and source evidence. Let bounded background work survive restart without a new hook and without blocking other threads. Preserve the first eligible completion while it is pending. Keep selection and transfer as distinct saved steps. Give the ordinary report follow-up a reusable private lookup contract and work identity. Scope enablement in this change to legacy Codex comparison verifiers and keep one reservation per original attempt.

### Match and deliver the report once

- Resolve a read against the exact verifier and its original turn by provider turn ID or independently proven source boundaries. Resolve raw rollout offsets at the machine, where complete source records can be checked before redaction and deduplication. Use the existing authenticated machine channel and keep report text and source evidence private. A later answer, incomplete span, conflicting association or source without the required proof cannot supply the original report.
- Reuse the comparison acceptance guards and idempotent registration. On a match, let only the original active attempt select the report, then use the existing private journal transfer and matching receipt. Duplicate Stops, delayed receipts and service restarts cannot create a second selection or delivery.

### Show an unresolved report and allow authorized replacement

- When bounded recovery cannot establish the report, expose a durable unresolved state on the affected verification attempt using existing comparison status. Give the owning build's active sub-lead enough information in its comparison roster to identify the exact round, slot and verifier to recover, with a safe reason. Report bodies and private source evidence stay in their existing custody. Preserve the unresolved attempt across restart and display its relationship to a replacement in the roster.
- Reuse the existing explicit comparison replacement workflow for the authorized owner. Bind the request to the active run, approval, revision, machine, unsealed round, exact current slot and predecessor, and require a fresh attempt ID. Admit at most one replacement or one selection of the original report. Use durable, replay-safe admission and journal retirement so a late result cannot become current after replacement and a restart or lost reply cannot create two replacements or discard evidence. A report selected for the original before replacement wins under the existing result rules. Preserve the original completion and source evidence, attempt history, reports and captures in their private stores. For pre-upgrade evidence, the active sub-lead may request reconciliation of the exact current legacy attempt. Use authoritative saved roster and machine lifecycle evidence to distinguish an attempt that cannot supply a report from a still-running attempt or one with a report selected or awaiting a transfer receipt. If exact provenance is absent, keep saved captures as evidence, surface the unresolved status, and use the same explicit replacement route when the predecessor is safe to retire. A missing field or elapsed time alone cannot retire an attempt. Unresolved records carry no verifier verdict. The replacement still must satisfy the current roster, journal receipt, verification, coverage and publication gates.

### Document Mockups owner recovery

- Add an owner runbook beside this plan and link it from the existing Mockups recovery note. Document the saved resend times, missing source identity, what the owners can match from their own roster and receipts, how to recognize an unresolved pre-upgrade attempt, and the exact authorized replacement steps. Keep the historical cause open and the existing worktree and authorization with the Mockups owners. Update the applicable guide and index, and update the workflow rules that govern verifier replacement.

### Focused validation

- `node test-support/supervised-run.js --timeout-ms 600000 --label verifier-machine -- node --test machine/test/service.test.js machine/test/comparison-runtime.test.js machine/test/comparison-custody.test.js machine/test/comparison-launch.test.js`
- `npm --prefix viewer test -- test/app-comparison-verifier-delivery.test.js test/app-comparison-rounds.test.js test/app-comparison-workflow.test.js test/app-comparison-workflow-integration.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js`
- In isolated machine fixtures, prove first-binding absence and bound unreadability through restart, correct resumed promotion, another owner's progress, and rejection of a stale, conflicting or suppressed Stop. After restoring the rollout, include a later answer and prove only the original turn supplies a report.
- In isolated hub and machine fixtures, hold transcript I/O while the hub acknowledges the accepted completion. Restart without replay, restore matching evidence and verify one selection, journal record and receipt. Repeat the completion and simulate a lost receipt. Exercise a later completion while original extraction waits. Prove a source with absent or conflicting evidence remains unresolved.
- Verify an authorized replacement of an unresolved current attempt with evidence retained, including a restart during admission and both race orderings against late extraction. Verify refusal for an unauthorized caller, wrong or stale binding, sealed round or replay that changes the request, and show replacement still needs normal verification to advance the build. Include a pre-upgrade Mockups-shaped record missing source identifiers.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-12

**Lanes:** Intent (gpt / gpt-6.2-sol, after two provider errors on the Claude session), Mechanics (gpt / gpt-6.2-sol); cross-family: no.

**Input:** `f5da8bafb8da48be215e317a843fada2149aef8e`. **State:** reserved.

**Changed since prior round:** Initial whole-Spec review.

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
