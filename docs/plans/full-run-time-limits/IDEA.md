---
slug: full-run-time-limits
status: confirmed  # draft | confirmed
mode: two-part   # thorough | two-part | proof-of-concept
created: 2026-12-21
---

# Make the full test run finish in time

## What we're building

The full test run (`test-support/full-run.sh`) finishes reliably inside its existing time
limits again, on the machines threads use.

## Why — the problem

The viewer Node suite now hits its 900-second limit, and the machine suite sometimes hits
its 1200-second limit. Threads that need a complete run before publishing get stuck.
Thread ddcc3cfa3989 is waiting on this.

## What good looks like

- A full run on a 12-core machine finishes with every suite inside its limit, repeatably, with
  enough room that a few more weeks of new tests don't push it back over.
- Tests that fail only because the machine is busy no longer fail in a full run.
- Every test that ran before still runs and checks the same things.

## Not doing

- Raising any suite's time limit.
- Dropping, skipping or weakening any test.

## Constraints

- Time limits stay as they are: viewer-node 900 s, machine 1200 s, others as set.
