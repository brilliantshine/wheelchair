---
slug: reuse-full-run
status: confirmed
mode: thorough
created: 2026-12-08
---

# Reuse passing tests after docs and prompt edits

## What we're building

When a later verification check calls for a docs or prompt edit, Wheelchair can reuse the full test run that already passed for the work. The edit still gets reviewed and any focused checks it needs still run.

## Why — the problem

A late wording correction can send completed work back through the entire test suite. Prompt edits currently select every suite, even if the only thing anyone needs to check again is the edited instruction.

## What good looks like

- Fixing ordinary prose in a README, guide, or other docs after a passing full run carries that result forward.
- Fixing prompt text after a passing full run carries that result forward, with focused checks where the prompt has a test that depends on it.
- When a later fix changes code, the thread still runs the checks required for that change.

## Not doing

- Redesigning verification levels or changing which checks count as a passing full run.

## Constraints

- Reuse starts from a passing full run for the work.
- Docs files that double as test data keep the checks their contents need.
