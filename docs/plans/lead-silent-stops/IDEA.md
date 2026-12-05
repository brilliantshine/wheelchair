---
slug: lead-silent-stops
status: confirmed
mode: thorough
created: 2026-12-05
---

# Recover missed turn-end hooks

## What we're building

Wheelchair should recover a missed turn-end notification after a normal chat send to a lead in an already-linked Claude or Codex session. It should do so while the hub and machine services stay running and the session record shows that same turn finished.

## Why — the problem

An agent can finish a turn while Wheelchair still shows it as working. Messages can stay queued because Wheelchair is waiting for a notification that never arrived.

## What good looks like

- An eligible finished chat turn releases queued messages even when its usual notification is missing.
- A delayed notification cannot end a newer turn or apply a recovery already recorded, including when it arrives after a restart.
- Work continues normally while the agent is still busy, waiting for permission, or between steps.

## Not doing

Automatic lead follow-through after a turn that Wheelchair has already recognized moved to the independent **Automatic lead follow-through** thread. That thread includes investigating read-only problem reports, asking before fixing them, and carrying chat, build, and PR work forward. Its source is the [pre-split plan](PLAN.md#decision-log) at commit `e3b65be0218a89c153ffb7a6c0349beabc390777`.

Startup briefs, Send now, browser-terminal turns, agent-only messages, and resuming an interrupted recovery after a service restart are outside this first release.

## Constraints

Use reliable evidence tied to the turn that actually ended. Preserve normal handling for sessions where recovery evidence is unavailable.
