---
slug: confirm-agent-message-start
status: planning
created: 2026-12-13
---

# Confirm agents start on delivered messages

**Idea:** [IDEA.md](IDEA.md). Current ownership and the parent review findings are in [MAP.md](MAP.md).

## Open Questions

None for the user yet.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Some agents have no usable log boundary | Define the initial fallback explicitly and ensure lost evidence cannot authorize retransmission | No | Open |
| 2 | Parent review rounds 1–3 flagged delivery and retry races | Resolve unbound or replaced panes, stale and out-of-order events, exact drafts, alert and hold interactions, lost replies, turn-start side effects, and private fields | No | Open |
| 3 | The feature adds a needs card and sender notice | Check whether existing alert surfaces cover both and which user-visible checks apply | No | Open |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan the full start check, safe retry and alerts using Thorough mode | Previously reviewed as one delivery behavior with coupled safety and recovery cases | user |
| 2 | Carry forward the split from the parent plan and build on the merged idle backstop | Parent Decisions 2, 8, 10 and 14 and S0/S2 at `5c2e59282` define the starting point. The final parent plan's rounds 1–3 record gaps to address. | adopted |
| 3 | Run the engineering pilot and save its result with the plan | Compare ownership before implementation and test the chosen design with one isolated follow-up | user |

## Spec

Draft pending the engineering pilot design comparison and normal review.

## Engineering pilot

### Initial approach (estimate)

Extend the hub's ordinary delivery path in `viewer/app/sessions.js` and the existing backstop helper in `viewer/app/delivery-checks.js`. The hub would own the reservation and attempt chain, apply each outcome once, and coordinate the queue, existing turn-start effects, alerts and hold. Reuse `viewer/app/cards.js` and `viewer/app/threads.js` for sender attribution and card behavior, plus `viewer/app/machine-client.js` where outcomes cross the HTTP boundary. Keep private attempt state out of public session and thread views.

On the machine, extend `runSubmit` and the existing activity poll in `machine/service.js` to persist a watch before sending a key, read connector evidence against its saved starting point, and report the result through the existing event spool. Reuse the adapter observations and evidence hooks in `connectors/{codex,claude,agy,kimi}/machine.js` and the clock and activity seam in `machine/lib/activity.js`. Keep delivery policy on the hub and the actual decision that it is safe to press a key on the machine. Expect focused coverage in `machine/test/` and `viewer/test/`.

### Follow-up request for the trial

Give an automatic retry 90 seconds of non-working time to show a start before raising the failed-delivery alert. The initial attempt and any attempt the user triggers by dismissing an alert keep their 60-second windows. Working time still does not count. An unsafe retry still alerts without sending a key or waiting for that window. A matching start within the longer window settles delivery once without an alert. Keep the existing idle backstop timing, Send now, and lead delivery behavior.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
