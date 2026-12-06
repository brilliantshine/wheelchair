---
slug: lead-account-succession
status: ready-for-review
created: 2026-12-05
---

# Switch lead accounts before usage runs out

**Idea:** `IDEA.md`

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan thoroughly. | Cover the handoff and its recovery cases together. | user |
| 2 | Overlap with bb4dfa1a4674: Leave automatic resumption of unfinished actions to Automatic lead follow-through, which is planning saved requests, decisions, and PR work across lead recovery. (overlap card c3e95885-6572-4289-80e1-3eec543ea42c) | Keep the lead account handoff focused on supplying thread context and delivering messages. | user |
| 3 | Overlap with 8bab39972da9: Try to preserve the outgoing lead's model and reasoning effort on another eligible account. If necessary, select a successor using the lead model settings and provider ladder. The other thread investigates the reported downgrade in the existing in-place switch. (overlap card a82c893b-285e-46fa-8e81-1dbf4ad098d3) | Preserve the current setup where possible and use Collin's lead preferences when it cannot carry over. | user |
| 4 | Switch automatically when usage reaches the existing reserve and an eligible alternative account is available. Make the handoff between turns. | Keep work moving while Collin is away. | user |
| 5 | Use “Superseded” for the status of a lead that handed off to a successor. | Distinguish an account handoff from other agents finishing their work. | user |
| 6 | Prepare a successor at a turn boundary, then transfer authority and mark the old lead Superseded only after the new session is ready. | A missing account or failed launch should leave the existing lead and its queue available. | defaulted |
| 7 | Preserve live children and deliver their work to the current lead through the succession link. | The account can change while mapping, design, review, build, or verification is underway. | defaulted |
| 8 | Give the successor a handoff message with the current workflow step and a readable path to the conversation history. | The recent-message window used for restart can omit earlier decisions and visible assistant replies. | defaulted |
| 9 | Use the agreed desktop and phone v2 mockups. | Preserve the approved layout and show Superseded on previous lead nodes. | user |

## Spec

### When to switch

Use the existing usage reserve to detect that a lead's account is getting low. Switch automatically at a turn boundary when an eligible alternative is available. Keep the current lead in place until a replacement is ready to take over.

### Handoff lifecycle

- Prepare a new lead session on the same thread and machine, with the existing branch, worktree, and member repositories. This applies to ordinary project-thread leads. Assistant and project-lead conversation sessions follow their existing placement paths.
- Use the thread's coordination boundary to reserve one successor attempt. A pending successor can establish readiness but cannot consume user or child turns, claim to be the current lead, or work in the thread until promoted. Respect thread admission and the existing machine/session authorization boundary.
- On readiness, atomically change the active lead, persist the predecessor link and finished state, and put the handoff context before any work queued for the successor. When a different provider takes over, subsequent starts use the active provider. Stop the superseded session and guard against late events or writes from it changing the active lead.
- If placement or startup fails, keep the old lead and its queue. Clean up failed candidates, release any handoff hold, and retry through normal scheduling when conditions change. Duplicate usage notifications, ready events and hub restarts must not create duplicate promotions or two leads processing work. An actual usage limit and an already pending handoff must resolve through one transition. Preserve regular limit handling where no succession is in progress.

### Thread context and recovery

- Send the successor an explicit handoff context with the current workflow step, the existing plan slug and files where present, open cards and their answers, live children and their assignments, and the recent exchange. Give it access to an ordered readable thread history including user messages, visible lead replies, and card decisions outside the recent window. Use the existing transcript and card access boundaries. Long history can be read on demand.
- Preserve queued user input, card answers, and child messages and reports. Deliver each event once across the cutover in queue order. A running child keeps its session and original starter for attribution. Route pending and later child messages, results, failures, and quiet checks to the current lead through the succession link, including after a second handoff. An orderly handoff keeps still-relevant reviews, design sessions, and build work running.
- Automatic lead follow-through owns saving and automatically resuming unfinished actions such as opening a PR. Use its continuation behavior when available.

### Successor account and model

Prefer a different eligible account that can run the outgoing lead's provider, model, and reasoning effort. If no such account is available, use the lead's current model settings and provider ladder to choose an eligible successor account, including on a different provider. Always exclude the outgoing account from successor placement. A handoff can proceed only when there is an eligible alternative.

### Agents

Show the succession links in order with the current lead on the right and earlier leads marked “Superseded.” Keep the current and most recent superseded lead discoverable together on a phone and let the user reach earlier leads. Keep the child tree and existing node details usable. Persist explicit succession links so an ordinary restart or failed startup does not imply an account handoff.

### Mockups

| Path | Screen and state | Size |
|------|------------------|------|
| `artifacts/mockup-agents-desktop-v2.html` | Agents after two account switches | 1280 × 800 |
| `artifacts/mockup-agents-phone-v2.html` | Agents with the most recent handoff visible | 390 × 844 |

### Validation

- Run `node --test viewer/test/app-switch.test.js viewer/test/app-balancer.test.js viewer/test/app-usage.test.js viewer/test/app-session-meta.test.js` for eligible placement, usage signals, turn boundaries, and recovery from a failed candidate. Add targeted succession coverage for automatic start, same-model preference and ladder fallback, no candidate, duplicate notifications and readiness, a failed launch, and a second handoff.
- Run `node --test viewer/test/app-agents.test.js viewer/test/app-chat.test.js viewer/test/app-lead-messages.test.js viewer/test/app-handoff-restart.test.js` for graph projection, preserved history, live children, and compatibility with ordinary restart. Cover messages and reports arriving before, during, and after promotion.
- Run `npm --prefix viewer run test:browser -- test/app-views.spec.js` for Agents at desktop and phone sizes. Cover the connector, Superseded state, repeated handoffs, access to earlier agents, and existing tree interactions.
- If the machine session launch or stop path changes, run `node --test machine/test/service.test.js machine/test/switch-http.test.js` using the machine fixtures.
- Update the matching user-guide entries and index. Keep role instructions and API documentation aligned with the handoff context and Agents data contract.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-05

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since previous round:** First round. Whole Spec in scope.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
