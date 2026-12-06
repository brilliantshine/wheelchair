---
slug: restart-live-lead
status: ready-for-review
created: 2026-12-06
---

# Restart a live lead from Agents

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

## Watch List

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Put the live restart control on Agents. | Collin chose Agents and confirmed the idea. | user |
| 2 | Use Thorough planning. | The placement answer continued planning without choosing a lighter mode. | defaulted |
| 3 | Use the existing Agents details panel and a confirmation. Skip a mockup. | The visible change is a single action with a confirmation and error feedback in the existing panel. | defaulted |
| 4 | Cover leads for work threads, including eligible package leads. | Assistant and project lead conversations have their own lifecycle and queue rules. | defaulted |
| 5 | Use ordinary restart placement for the replacement. | Restart should respect the thread's provider and current account availability. | defaulted |

## Spec

### Agents control

- In the selected work-thread lead's details, add **Restart lead** near **Open terminal**. Use hub-provided eligibility for a live or waiting root lead. Exclude assistant and project lead conversations, archived or frozen threads, and other nodes. Keep the existing stopped-lead recovery on the thread page.
- Confirm before sending the request. Explain that restart ends the current turn and retains the thread and its saved work. Cancel leaves the lead running. Disable repeat submission while the request is pending.
- On success, refresh and select the returned lead so its status, model and account are visible when available. Respect a user's selection change while the request is pending. Use the existing waiting state when no slot is available.
- On refusal or failure, keep the error visible through refresh. If the old lead has stopped and there is no replacement, offer a link to its thread for the existing stopped-lead restart. Refresh on a stale request so the old selection does not encourage another restart of the wrong session.

### Restart and recovery

- Extend the authenticated thread restart operation with an explicit, validated expected lead session name for live restart. Existing requests without a target keep their stopped-only behavior. Check the target under the existing coordinated thread lock. Missing, stale or ineligible targets cannot stop a lead. Preserve existing project, package, handoff and admission checks and refuse archived threads on the live path.
- Use the managed session stop lifecycle. For a waiting lead, remove it from the wait queue through that lifecycle. For a running lead, require a confirmed stop of the named machine session before starting a replacement. A pending or failed stop surfaces an error and starts nothing. Account for a machine that reports a session stopped while its process is still running. Keep stop behavior for other requests compatible.
- Reuse normal restart placement, worktree, branch and restart context. Preserve saved files, commits and cards. An active turn is interrupted and may be incomplete.
- Persist the replacement identity, fresh restart context and queue handoff before the machine can start that replacement. Keep the restart recoverable if the hub stops between confirming the old lead's exit and launching the replacement, or while launch is in progress. Restore or retry the same replacement identity after a lost start response, using the machine's same-name start behavior and existing unanswered-start handling. A fresh identity is allowed only after reconciling the earlier attempt as definitively stopped or never started. A known start failure leaves queued messages available for ordinary stopped-lead retry. Concurrent or retried live requests with the old name cannot restart a replacement, including one that is waiting.
- Other managed sessions keep running. Preserve their ownership records. Resolve a stopped lead addressed by a same-thread message, result card, reviewer/verifier report, child turn failure or child session-ended notice to the current live lead on that thread. If none is live, keep the notification in the addressed lead's queue for ordinary restart to transfer. Keep existing routing for live recipients and other roles.
- Include deliberate restart and forwarding information in the replacement's restart context. Update the lead restart instructions in `protocol/app/lead.md` so a replacement preserves a live designer with a current assignment whose reports it will receive. Keep ordinary restart and obsolete-session cleanup behavior.
- Update the page-facing restart API contract and the Agents guide and guide index. If the machine API contract changes, update its matching API documentation.

### Validation

- `node --test viewer/test/app-agents.test.js viewer/test/app-hub.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-lead-messages.test.js viewer/test/app-session-meta.test.js viewer/test/protocol-rules.test.js`. Cover successful restart, saved worktree and queue reuse, waiting lead, stale or duplicate target, pending or failed stop, protected threads, start failure and retry, hub interruption and lost start acknowledgement, and continued child messages, reports and lifecycle notices.
- `node --test machine/test/service.test.js machine/test/name-guard.test.js`. If the stop boundary changes, cover exact target and confirmation when tmux still lists the old lead. Use fake tmux.
- `npm --prefix viewer run test:browser -- app-views.spec.js app-threads.spec.js`. Cover Agents confirmation and cancellation, replacement selection, persistent failure and recovery, and the existing stopped-lead control.

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

### Round 1 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 0:** n/a (first round, whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | An unanswered machine start can leave two leads in the same worktree on retry. | upheld | Keep a recoverable replacement identity and reconcile it before a new launch. |
| Mechanics | major | Hub interruption after launch can strand restart context and queued messages. | upheld | Persist context and queue handoff before machine start. |
| Mechanics | major | Existing restart instructions would stop an active designer even after forwarding is added. | upheld | Mark deliberate restart in context and update the lead instructions. |
| Mechanics | major | Child failure and exit notices can remain on the stopped starter. | upheld | Include lifecycle notices in successor routing. |
| Mechanics | minor | The targeted suite omitted the managed name guard. | upheld | Add the command selected by the test map. |
| Intent | minor | Per-replacement tracking is unnecessary for forwarding. | upheld | Use the thread's live lead when a notification is addressed to a stopped lead. |

### Round 2 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 1:** Durable replacement and queue handoff, restart recovery after an unanswered start, successor routing for child activity, retaining an active designer on deliberate restart, and targeted validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|

## Prior Work

| Spec item | State | Evidence | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|

## Log
