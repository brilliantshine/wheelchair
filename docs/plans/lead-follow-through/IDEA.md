---
slug: lead-follow-through
status: confirmed
mode: thorough
created: 2026-12-05
---

# Automatic lead follow-through

## What we're building

When a lead ends a turn with an authorized next step still waiting, Wheelchair gives it a chance to pick up where it left off. This applies to chat requests, card decisions, builds, and pull requests, including work that carries through a restart.

## Why — the problem

A lead can stop after an interim reply or partway through a build handoff. Today Collin can have to come back and tell it to keep going even though the next step was already clear.

## What good looks like

- Direct requests, go-aheads, and corrections to active work carry forward automatically.
- When Collin reports a concrete problem and there's an obvious read-only check, the lead checks and shows the evidence. If it finds a plausible fix, it asks on a card before fixing, planning, or opening a follow-up. If the PR state changes which action applies, it asks again.
- An answered conversation or a real wait for a decision, permission, another agent, or a running command can end normally. A wait on one piece of work leaves other authorized requests free to proceed.
- Build approvals and PR handoffs survive a restart. The lead picks up at the step still due and avoids repeating a completed step.

## Not doing

The parent thread owns detecting missed turn-end signals. This work starts from the turn-end signal Wheelchair already exposes. Follow-through is always available in ordinary lead threads, with no composer toggle, model selection change, or card asking Collin to restart an idle lead.

Recovery of an interrupted usage-limit account switch goes in the **Recover interrupted usage-limit account switches** follow-up. This plan uses the existing switch lifecycle and preserves unfinished work when the usual continuation arrives.

## Constraints

Automatic follow-through stays within the scope Collin already authorized. A problem report alone authorizes a read-only investigation. A fix, planning, or a new follow-up requires explicit consent for that action. Recovery must preserve ordinary conversation, respect active work and waits, and avoid replaying instructions or actions.
