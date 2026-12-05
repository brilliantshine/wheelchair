---
slug: lead-silent-stops
status: confirmed
mode: thorough
created: 2026-12-05
---

# Recover missed turn-end hooks

## What we're building

Wheelchair should recover the end of a Claude or Codex turn when the usual notification goes missing and the session has reliable evidence that the turn finished.

## Why — the problem

An agent can finish a turn while Wheelchair still shows it as working. Messages can stay queued because Wheelchair is waiting for a notification that never arrived.

## What good looks like

- An eligible finished turn releases queued messages even when its usual notification is missing.
- A delayed notification or service restart cannot end a newer turn or deliver the same completion twice.
- Work continues normally while the agent is still busy, waiting for permission, or between steps.

## Not doing

Automatic lead follow-through after a turn that Wheelchair has already recognized moved to the independent **Automatic lead follow-through** thread. That thread includes investigating read-only problem reports, asking before fixing them, and carrying chat, build, and PR work forward. Its source is the [pre-split plan](PLAN.md#decision-log) at commit `e3b65be0218a89c153ffb7a6c0349beabc390777`.

## Constraints

Use reliable evidence tied to the turn that actually ended. Preserve normal handling for sessions where recovery evidence is unavailable.
