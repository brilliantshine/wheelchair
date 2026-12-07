---
slug: orphaned-test-processes
status: confirmed
mode: thorough
created: 2026-12-06
---

# Stop orphaned test processes

## What we're building

Find and fix the reported machine and viewer test hangs. Give test runs a time limit and make sure their child processes exit when the run finishes, times out, or is cancelled.

## Why — the problem

On hearth, 24 old Node test and verifier processes were still alive days after some of their runs. One machine test used a full CPU core for more than nine hours. Stale runs burn CPU that active work needs.

## What good looks like

- Investigate the reported hangs in the machine service and switch HTTP tests and the named viewer test files. Fix causes that can be confirmed and record what evidence is missing for any remaining reports.
- If a test stalls, the run ends within a known time and reports where it stalled.
- After completion, timeout, or cancellation, Node processes the run started are gone. This covers full and targeted runs, including when a verifier starts them.

## Not doing

Machine-wide cleanup of existing processes. Stopping ad-hoc verifier commands outside the supervised test runners moves to the follow-up thread “Stop orphaned verifier commands.”

## Constraints

Test cleanup must leave concurrent runs and live services alone. Keep verification working on Linux and macOS.
