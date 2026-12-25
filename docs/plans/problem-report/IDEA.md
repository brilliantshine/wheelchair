---
slug: problem-report
status: confirmed
mode: two-part
created: 2026-12-23
---

# Problem report button

## What we're building

A button in the wheelchair app that gathers the logs around a problem into one report,
with sensitive information filtered out. Anyone running wheelchair can make one and hand it
to Collin, who uses it to fix the bug.

## Why — the problem

When something breaks, the evidence is spread over the app's log, each machine's log and
the thread's own records, most of it readable only from a terminal. Errors in the browser
are not recorded at all. Raw logs can also hold private information, so nobody can safely
pass them on as they are.

## What good looks like

- Someone who hits a problem can make a report from the app, on a phone or a computer,
  without opening a terminal.
- They can add what went wrong in their own words.
- They can see what the report contains before it goes anywhere.
- The report leaves out passwords, keys and personal details.
- Collin, or an agent he gives it to, can start on the bug from the report: what happened,
  when, and which version of wheelchair was running.

## Not doing

- Sending reports anywhere automatically. A person always decides to share one.
- Constant monitoring or usage tracking.
- Diagnosing or fixing the bug inside the report itself.

## Constraints

- Follows the repository's CONTRIBUTING.md.
- Filtering sensitive information is part of the first version and cannot be postponed.
