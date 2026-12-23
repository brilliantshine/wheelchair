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

| 5 | Use a bounded native thread overview with explicit omissions and a link to the full thread. | The project-lead CLI promises full card and queue details. The native overview can remain useful when a transcript cannot be safely decoded within its budget. | review-round-1 |
| 6 | Include the supported update or restart steps when version evidence shows the running tool list is stale. | Fresh discovery and the affected session's tool list can differ. | review-round-1 |

## Spec

### Busy thread detail reads

- Make the native project-lead `thread` call return a compact overview through the authenticated project-lead route. Preserve useful small-thread detail and eligible pre-import messages. The existing CLI `thread <id>` and assistant reads retain their current response contracts. Use a machine-selected native variant or a separate authenticated read operation so ordinary callers do not opt into the compact response implicitly.
- Always prioritize the authorized thread identity and status, current waiting card identifiers and summaries, lead status, and verified unopened-stub context and attachment references within the response budget. Use an explicit summary projection. Bound the number and size of card, queue, peer, imported-history and attachment fields and mark omissions or clipping. Include a link to the full authorized thread for remaining detail. Return a well-formed serialized UTF-8 response below the existing 512 KiB native cap, with clipping at character boundaries.
- Include up to 30 recent eligible chat items when the existing visibility and sent-message reconciliation can be preserved within the request budget. Use complete parsed sources or verified parser checkpoints and preserve attachment references and existing project-lead visibility rules. A missing or unreadable source must not be replaced by raw transcript text or unmatched durable inputs. Apply separate limits before reading a cold transcript or sent spill, a shared byte and source-count budget, and a request deadline below the native transport deadline. Skip a source that cannot be processed safely within those limits. The compact path must not call the full cold chat collector. Reuse a complete cached projection when available and still valid under the existing visibility checks.
- Mark when recent history is partial or unavailable and keep the current overview useful. A fresh read retries temporarily unavailable sources within the same limits. The full thread link remains available for old, oversized, and unavailable ranges. The native overview has no pagination cursor, so an incomplete read cannot move past a missing range. Apply project scope and sanitization on every call, including for previously cached data.

### Escalation in project chat

- Expose only question, needs, resolve and retract from the native project-lead role's escalation surface. Reuse existing card validation, delivery identity, and machine/hub project-lead card admission. Reject other card types locally and keep thread and follow-submit identity machine-derived. Resolve and retract use the existing eligible-card rules and target only the project lead's own chat. A confirmed close returns the target card ID and the resolved or retracted outcome. A queued or unconfirmed delivery returns its actual state without claiming that the card closed.
- A delegated follow update can post a question or needs that is visible in project chat although its plain response stays hidden. A later authorized turn can close the card. Read-only follow updates, quiet scheduled turns and stale or out-of-scope identities retain their existing denials. Provider transport changes outside the native path are out of scope.

### Existing project actions

- Verify native discovery for save-idea, board-move, board-group, edit-stub, memory-save and memory-correct and confirm each forwards through its current scoped dispatch. Extend the existing native parity fixture for missing dispatch coverage and reuse the project-lead parity fixtures for application behavior. Keep placement, stub preconditions, and memory write proof checks in their current owners.
- Compare the machine service revision and a fresh native project-lead tools listing with the affected session's tool list where safely observable. Record the builds and results, including checks unavailable in the current environment. If a fresh connection exposes and routes all six actions, keep the existing implementation. When evidence identifies a stale session or machine service, the handoff names it and gives the exact supported app restart or update steps in order, followed by how to check the tool list again. If the affected running session cannot be inspected, state that limit and give the same check and conditional recovery steps. Keep state-changing checks in isolated fixtures. Existing user sessions and services are restarted only with authorization.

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
**Outcome:** unclean

**Changed since Round 0:** Initial whole-Spec review.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Running tool discovery can be stale without a recovery path. | upheld | Deliver a targeted update or restart check with steps and version evidence. |
| Intent | minor | Separate card and queue cursor contracts add scope and may break the CLI promise. | upheld | Bound the native overview independently and preserve the existing CLI read. |
| Mechanics | blocking | A new import cutoff would remove eligible project-lead history. | upheld | Preserve the current project-lead eligibility. |
| Mechanics | blocking | Partial parsing can lose turn visibility, sent reconciliation or attachments. | upheld | Require complete parsed sources or valid checkpoints and preserve reconciliation. |
| Mechanics | major | Cold transcript and sent-spill reads can exceed the native deadline. | upheld | Set source, byte and deadline limits before cold reads and return the overview on partial history. |
| Mechanics | major | A page cursor can skip timed-out source ranges. | upheld | Use a fresh overview retry and link to full history. |
| Mechanics | minor | Summary histories and waiting fields can consume the response budget. | upheld | Use an explicit bounded projection and prioritize current waiting details. |
| Mechanics | minor | Card acknowledgments can omit the close outcome and target. | upheld | Preserve target-specific confirmation and distinguish pending delivery. |

### Round 2 — 2026-12-23

**Lanes:** intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `5af31d92d3e1200a8e7f52f6b80049c494302c37`.
**State:** reserved

**Changed since Round 1:** Bounded native overview preserves the CLI contract and existing visibility. Added partial-history recovery, close acknowledgments, and a stale-tool recovery handoff.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
