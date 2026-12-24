---
slug: problem-report
status: draft
mode: thorough
created: 2026-12-23
---

# Problem report button

## What we're building

A button in the wheelchair app that gathers the logs around a problem into one report,
with sensitive information filtered out, so the report can be used to fix the bug.

## Why — the problem

When something breaks, the evidence is spread over the app's log, each machine's log and
the thread's own records, most of it readable only from a terminal. Errors in the browser
are not recorded at all. Raw logs can also hold private information.

## What good looks like

- Collin presses one button and gets a report an agent or person can start a bugfix from.
- The report does not contain sensitive information.

## Not doing

To be settled with Collin before this is confirmed.

## Constraints

- Follows the repository's CONTRIBUTING.md.
