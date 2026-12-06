---
slug: durable-lead-message-delivery
status: ready-for-review
created: 2026-12-06
---

# Durable lead message delivery

**Idea:** `IDEA.md`. See `MAP.md` for current code and the two parent proposals.

## Open Questions

## Watch List

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode and the confirmed scope. | Both parent threads need the shared delivery guarantees. | user |
| 2 | Keep receipts tied to the original session and serialize a final unsent decision against dispatch. | A missing response or empty lookup can race a request that is still in flight. | defaulted |
| 3 | Reuse managed-turn and receipt code where it already records acceptance or completion. Enroll ordinary lead deliveries through an explicit protocol boundary. | Both services need to distinguish durable receipts from legacy submit responses during upgrades. | defaulted |
| 4 | Leave uncertain input at the front of delivery and keep checking receipts. | A timeout alone cannot authorize replay or let a successor receive later messages first. | defaulted |

## Spec

### 1. Reserve and dispatch input

- Use one durable input-receipt contract for lead queue dispatch, including ordinary messages, card answers, saved reviewer results, Send now, and queued restart context. Cover lead sessions across providers. Keep Codex-specific correlation in the connector and preserve provider-specific submit/turn behavior. Existing managed and protected submissions must use or interoperate with the same receipt record for an enrolled operation. Keep existing non-lead delivery on its current path.
- Under the hub thread lock, reserve an ID and save the original machine, session identity, operation kind, immutable rendered text and writing-style version, and the entry's identity and order before sending. Save the transition to possible dispatch before the request leaves. Reuse the ID and exact payload for same-operation retries. Persist a matching reservation for browser Enter/C-m for enrolled leads when it can change turn ownership, including when the hub thinks the lead is idle. This includes empty Enter and Enter that adds input to an active turn. Save enough prior ownership to reconcile a waiting completion. Keep request transport independent of relay calls that need the same lock. If transport runs outside the lock, revalidate the reservation and ownership when its response comes back.
- Use a versioned, hub-authenticated machine input route outside the legacy submit/keys route patterns. Only positive evidence that the machine lacks support before enrolled input could have executed permits legacy dispatch. Timeout, transport failure and ambiguous responses preserve the reservation. An old hub keeps its existing routes on a new machine. For work already queued or active at upgrade, preserve existing state and recover it using its original protocol where possible. Do not infer acceptance or a safe retry solely from a missing record. Document the guarantees for each version combination.

### 2. Keep recoverable machine receipts

- Serialize receipt lookup/finalization, physical input and hook ownership changes per machine session. Persist the intent before any paste or keypress, and the acceptance and associated turn identity or generation before replying. Bind the receipt to the machine session instance, operation kind and payload fingerprint so reuse with a different input is refused. Reuse private state and keep diagnostics free of prompt text. Restore receipts and current/completed turn facts after machine restart, even when the original lead is gone. Retention must protect unresolved references and any terminal fence that a late request could reach. Never evict a receipt merely because a fixed count of newer operations arrived.
- Use explicit dispositions: accepted with active or ended turn identity, pending evidence or unknown, buffered draft, definite no-effect or finalized unsent. Browser Enter also distinguishes no-op, same-turn input and a confirmed newer turn, using provider evidence where the keypress alone cannot establish that distinction. Use stable machine/session-scoped turn identity and preserve any newer turn's ownership when evidence for an older turn arrives. An accepted Enter joining an existing turn must not invent a new turn.
- The read-only lookup must never paste or press a key. An absent operation is insufficient to release ownership. A separate authenticated finalize call on the original machine returns the recorded disposition or writes a terminal unsent fence before replying if it can establish no side effect. Dispatch checks that fence before taking any action. A safely retryable no-effect result can use the same ID only while unfenced. If finalization proves unsent and the entry remains queued, allocate a fresh ID for its next dispatch. If a request may have changed the terminal and available evidence cannot resolve that, keep it unknown. Process death at the boundary between tmux and receipt persistence is an unknown unless durable or provider evidence settles it.
- Persist the successful-paste/definitely-failed-Enter case as a buffered draft. Retry only Enter on the original recipient after confirming the exact pinned payload is still buffered. Do not paste on an uncertain or changed composer. A later retry may paste only after proving and closing out the original effect safely. Persist the necessary evidence before each external effect so a restart between paste, Enter and the receipt write cannot cause automatic double typing.

### 3. Settle the queue and turn together

- Reconcile unresolved operations on startup and queue retries independently of idle, usage, permissions, restart and ordinary dispatch holds. Original-machine receipt queries also run after replacement. On acceptance, save the history entry and queue removal as one durable hub transition keyed by submission ID, carrying the actual rendered payload/version and original recipient. Advance only that recipient's delivered style version. Guard against duplicate history through retries and any history spill. A completed receipt consumes the entry without restoring busy. An accepted current active turn keeps later ordinary sends waiting until completion. Revalidate against any newer or already applied turn state.
- Preserve one saved reviewer report per ordinary turn. On replacement keep any unresolved old operation tied to the original session and establish a durable ordering barrier before later messages can dispatch, including Send now. If accepted, settle once against the original recipient and resume the replacement's normal ordering. If finalized unsent, put the entry back before its former successors, preserving existing restart context ordering once delivery resumes. Show existing delivery error/status UI while genuinely uncertain. No timeout may clear ownership or let a later entry skip the barrier. Take back follows existing user-message eligibility plus proven no effect. An outstanding operation requires machine finalization before removal, including when the initial lookup is empty. The UI and API use the same disposition rule and keep legacy behavior for legacy entries.
- Defer genuine completions while submit or Enter ownership could change which turn is current. Preserve original completion identity and event data, including usage and limit information, in the existing durable machine spool/state if the machine cannot yet attribute it and in hub state if the hub cannot yet apply it. Durable deferral must precede acknowledgment or deletion of the source event. Revisit after either restart and receipt settlement, including no-op and finalized-unsent Enter. Apply a completion once to its matching turn. It may settle an older operation without releasing a newer active turn or consuming its usage. Save the resulting state before trying the next delivery. Keep relay off the machine lock used by the next submit. Preserve the managed Codex completion path and existing holds. A pending Enter also blocks new queue sends and Send now even if the hub considered the lead idle.

### 4. Integration boundaries

- Document how future lead succession can ask whether a reservation is settled and whether its original turn is active or ended. Only a settled receipt clears this delivery boundary. Account selection, machine preparation, succession fencing, and Agents display are outside scope.
- Keep Codex completion inference in its existing owner. This change supplies durable input ownership and completion application around the managed-turn path and preserves one-report-per-turn delivery. Keep any provider-specific parsing and evidence in its connector. Update the connector contract and router if interfaces move. Document durable input and mixed-version behavior in the machine and viewer APIs. Update the Threads guide, guide index and shifted source references. Update affected ownership routers.

### Validation

- `node --test machine/test/service.test.js machine/test/codex-missed-turn-end.test.js machine/test/codex-lead-recovery.test.js machine/test/agy-submit-recovery.test.js`. Use fake tmux and temporary state. Exercise accepted/active and accepted/ended receipts, ordinary non-Codex acceptance across restart, absent lookup and late dispatch after finalization, duplicate and mismatched IDs, ambiguous interruption around paste and Enter, confirmed draft with Enter-only retry after restart, and empty, same-turn and newer-turn Codex Enter. Verify genuine completion and usage survive deferral, startup and replay. Assert no terminal effects from lookup or unsupported endpoints.
- `node --test viewer/test/app-hub.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-live-restart.test.js`. Use isolated hub and machine instances and count actual terminal writes and sent history. Lose the acknowledgment for the input that starts a turn with two saved reviewer results waiting. Restart the hub and machine before receipt settlement. Cover both a completion before the acknowledgment and a turn still running. Exercise lost acknowledgment for a released report, late replay of the prior completion, one report per ordinary turn, receipt lookup under a hold, both mixed-version directions, replacement with an unavailable original machine followed by accepted and finalized-unsent outcomes, and user Take back using a late request race. Change the writing style between paste and retry and assert history and the delivered version match the pinned payload. Lose Enter's response and prove neither ordinary delivery nor Send now escapes the hold. Cover a genuine completion deferred across each restart and applied once after the Enter resolves, plus a newer turn that the old end cannot release.
- `npm --prefix viewer run test:browser -- test/app-take-back.spec.js test/app-send-now.spec.js`. Cover the visible eligibility and status of a confirmed-unsent versus an unresolved message and preserve ordinary Send now behavior.
- `node connectors/export.js --check` if a manifest changes.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since previous round:** First review of the full Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| Receipt and turn correlation | partial | `machine/lib/managed-turns.js`, `viewer/app/lead-recovery.js`, and parent proposals linked in MAP.md | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
