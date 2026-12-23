---
slug: thread-11075c7c41de
status: confirmed
mode: thorough
created: 2026-12-23
---

# Fix native project-lead tool gaps

## What we're building

Native project leads can inspect busy threads and raise decisions in project chat during delegated updates. We’ll also check that the running app exposes the documented tools for saving ideas, organizing the board, editing unopened stubs, and saving or correcting project memory.

## Why

Reading a busy thread can return a generic tool error. Delegated updates hide plain replies, so a missing escalation card can leave a decision out of sight. The running app was reported to lack several tools already declared in the checkout.

## What good looks like

- A project lead can inspect threads with long histories and many sessions.
- A project lead can ask a question or flag a blocker in project chat during a delegated update, then close the card when it is answered or withdrawn.
- The six reported actions are available in the running native tool set and work through the existing project controls.

## Constraints

Keep thread access scoped to the project and preserve the existing rules for approvals and delegation.
