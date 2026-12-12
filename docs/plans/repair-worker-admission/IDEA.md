---
slug: repair-worker-admission
status: confirmed
mode: thorough
created: 2026-12-12
---

# Let repair workers start during Full verification

## What we're building

When Full verification finds a problem, Wheelchair should let the agent running the build launch a worker for an eligible repair task. The launch should use the current build's task records and keep the thread showing Verify progress.

## Why — the problem

Mockups and Archive both hit “worker task is not active” while trying to start a repair worker for a pending task. The hub looks at the pinned progress card to check the task. During verification, that card has no task rows, so the hub refuses the launch before it reaches the machine.

## What good looks like

- The normal build-to-Full-verification flow can launch a worker for a valid pending repair while Verify stays visible.
- Wheelchair refuses unrelated, completed, and stale tasks. An exact retry keeps its launch identity, and the comparison report remains attributable to the worker and task that produced it.
- After deployment, the Mockups build has documented steps to resume T2 and T3.

## Not doing

Missing verifier reports are covered by a separate thread.
Recovery of an interrupted machine dispatch and its prepared checkout is tracked in the dependent follow-up for this plan.

## Constraints

- This fix ships independently of the Mockups changes.
- Launches stay bound to the exact build that owns the task.
