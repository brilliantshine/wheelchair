---
slug: startup-recovery
status: confirmed
mode: thorough
created: 2026-12-04
---

# Recovering a waiting lead start

## What we're building

When the login check confirms that a waiting lead needs sign-in, the assistant names the provider, account and machine. If contact with the machine drops before Wheelchair sends the launch request, an accepted start can keep waiting and resume when the machine returns.

## Why — the problem

A startup notice can tell you a lead is waiting without telling you where to sign in. Losing contact with the machine during a retry can also turn a wait into a failed start, even though the machine may be back shortly.

## What good looks like

- When sign-in is needed, the notice gives a specific next step in Settings and names the account and machine.
- While the same sign-in issue persists, retries keep one request. It closes when it stops blocking the start.
- If the machine briefly drops out while Wheelchair is still getting ready to launch, it keeps the start and the first message and retries when it can reach the machine again.

## Not doing

- Changes to sign-in itself, usage-limit behavior, general assistant notices, or failures after Wheelchair sends a launch request.
- Diagnosing Codex refresh refusals when Settings shows the account signed in. That and the longer checks go into a follow-up.

## Constraints

- Sign-in instructions require evidence that the account needs sign-in.
- The recovery applies to an accepted lead start that is still waiting.
