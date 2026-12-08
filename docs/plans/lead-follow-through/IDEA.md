---
slug: lead-follow-through
status: confirmed
mode: two-part
created: 2026-12-05
---

# Automatic lead follow-through

## What we're building

When a lead ends a turn with an authorized next step still waiting, Wheelchair gives it a chance to pick up where it left off. The first release covers confirmed chat requests and consent decisions, including unfinished work an ordinary lead restart can verify.

## Why — the problem

A lead can stop after an interim reply or partway through a build handoff. Today Collin can have to come back and tell it to keep going even though the next step was already clear.

## What good looks like

- Replies and read-only investigations can proceed from regular chat. A correction or stop still updates the work it names.
- A fix, plan, or follow-up started from chat requires confirmation on the exact card, including a separate direct request. Approve with its affirmative button or a clear affirmative answer in its text box.
- When Collin reports a concrete problem and there's an obvious read-only check, the lead checks and shows the evidence. If it finds a plausible fix, it asks on a card before fixing, planning, or opening a follow-up. If the PR state changes which action applies, it asks again.
- An answered conversation or a real wait for a decision, permission, another agent, or a running command can end normally. A wait on one piece of work leaves other authorized requests free to proceed.
- After an ordinary restart, the lead picks up unfinished work when the app can confirm what arrived and which step is still due.

## Not doing

The parent thread owns detecting missed turn-end signals. This work starts from the turn-end signal Wheelchair already exposes. Follow-through is always available in ordinary lead threads, with no composer toggle, model selection change, or card asking Collin to restart an idle lead.

Automatic build and PR handoffs go in **Resume build and PR handoffs**. Automatic follow-through across usage limits, including normal continuations and interrupted account switches, goes in **Recover interrupted usage-limit account switches**. Existing build, PR, and account-limit workflows remain available. The Two-part follow-up will cover uncertain delivery, peer and delegated replies, command cancellation, and recovery across service interruption or export.

## Constraints

Automatic follow-through stays within the scope Collin already authorized. A problem report alone authorizes a read-only investigation. A fix, planning, or a new follow-up requires consent on the exact card that offers the action. **Leave it** ends that offer. Collin chose **Confirm chat changes** on card `b1626e5b-0d50-4a76-a3cd-96827a1a28aa`. This extends **Approve on the card** to separate direct chat requests. Recovery must preserve ordinary conversation, respect active work and waits, and avoid replaying instructions or actions.
