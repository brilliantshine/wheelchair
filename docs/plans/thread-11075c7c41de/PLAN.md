---
slug: thread-11075c7c41de
status: ready-for-review
created: 2026-12-23
---

# Fix native project-lead tools

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Use Thorough mode and cover all three reported gaps. | The user selected Thorough and confirmed the scope. | user |
| 2 | Bound project-lead detail reads before transport and return continuation information. | Increasing the response cap alone leaves transcript fan-out and oversized individual entries. | defaulted |
| 3 | Add a narrow native escalation surface over the existing machine and hub card path. | Those layers already know which project chat and turn are authorized. | defaulted |
| 4 | Verify the six existing native actions with the actual discovery and dispatch path. | The parity commit is present on main, and its fixture passes. The affected running session's tool list remains unverified. | defaulted |

## Spec

### Busy thread detail reads

- Add optional continuation to the project-lead `thread` action across native discovery and the authenticated request path. A call with only a thread ID returns the current summary and newest eligible details. Preserve ordinary small-thread fields, including waiting card IDs, unopened-stub context and attachment references under the existing policy. Keep the assistant's ordinary reads and the project board behavior compatible.
- Bound the project-lead detail path's transcript work before the full-chat collector. Read lead history newest first through bounded batches, without opening every historical transcript just to serve the first page. A missing or slow historical source must leave available details usable and explicitly mark any unavailable portion. Use a per-request deadline with enough time to return within the native transport deadline.
- Page chat, open cards, and queues independently where needed to keep actions usable even with a very long history. Apply existing project scope, import cutoff and safe field filtering on every request. Continuations are bound to the thread and section, use stable ordering and a tie-breaker, and have no authority of their own. Invalid or mismatched continuations return an actionable error. A new entry inserted before an existing paging boundary must not make previously eligible entries repeat or disappear.
- Bound the serialized UTF-8 response below the existing 512 KiB cap. Clip an individually oversized field at a safe character boundary, clearly marking clipping and preserving IDs and continuation metadata. Exercise oversized Unicode records, many sessions, numerous open cards or queued entries, incomplete sources, existing small-read callers and cross-project refusal in isolated fixtures. Keep the global cap and general timeout in place.

### Escalation in project chat

- Expose only question, needs, resolve and retract from the native project-lead role's escalation surface. Reuse existing card validation, delivery identity, and machine/hub project-lead card admission. Reject other card types locally and keep thread and follow-submit identity machine-derived. Resolve and retract use the existing eligible-card rules and target only the project lead's own chat.
- A delegated follow update can post a question or needs that is visible in project chat although its plain response stays hidden. A later authorized turn can close the card. Read-only follow updates, quiet scheduled turns and stale or out-of-scope identities retain their existing denials. Provider transport changes outside the native path are out of scope.

### Existing project actions

- Verify native discovery for save-idea, board-move, board-group, edit-stub, memory-save and memory-correct and confirm each forwards through its current scoped dispatch. Extend the existing native parity fixture for missing dispatch coverage and reuse the project-lead parity fixtures for application behavior. Keep placement, stub preconditions, and memory write proof checks in their current owners.
- Compare the machine service revision and a fresh native project-lead tools listing with the affected session's tool list where safely observable. Record the builds and results, including checks unavailable in the current environment. If an updated session already exposes and routes all six actions, no duplicate implementation is needed. Keep state-changing checks in isolated fixtures and do not restart existing sessions or services for this investigation.

### Validation

- `node --test machine/test/native-runner.test.js machine/test/project-lead-delegation.test.js`
- `npm --prefix viewer test -- test/app-project-lead-parity.test.js test/app-project-delegation.test.js test/project-lead.test.js`
- Use the existing project-lead fixtures for scoped history pagination and denied-card coverage. Follow the repo's test picker for touched paths. Update the project-lead tool contract and the matching guide entry and index if the user-facing instructions change.

## Accepted Risks

None recorded.

## Check Once Built

None recorded.

## Review Rounds


### Round 1 — 2026-12-23

**Lanes:** intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `71d076cd6422526f3aafc5888cd54307b2b67372`.
**State:** reserved

**Changed since Round 0:** Initial whole-Spec review.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
