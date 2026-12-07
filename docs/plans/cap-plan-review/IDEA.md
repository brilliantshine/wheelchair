---
slug: cap-plan-review
status: confirmed
mode: thorough
created: 2026-12-06
---

# Cap plan review rounds

## What we're building

Set a hard limit on plan review and have later reviews check what changed. Once the core design is clear, give Collin a way to move toward build with open implementation questions recorded as checks against the finished code.

## Why — the problem

Durable lead message delivery went through 51 plan review rounds without reaching build. Each new review could reopen settled parts of the plan, and each decision to keep going reset the review budget. Timing and provider questions kept generating prose changes even when the answers depended on the eventual code.

## What good looks like

- The thread stops launching review rounds when it reaches the total limit, even after Collin chooses to keep going or the lead restarts.
- Later reviews stay focused on what changed. Timing, event ordering, and provider behavior become checks against working code when the plan already says what should happen.
- Collin can choose to move toward build with those checks recorded. A real gap in what the feature should do still gets resolved before build.
- The role instructions, plan template, and protocol checks agree on the workflow.

## Not doing

- Revising the Durable lead message delivery plan itself.
- Changing how implementation and pull request repair are reviewed.

## Constraints

- Keep the Ready check and Collin's Start building decision in place.
- Preserve the existing rules for issues that must always be fixed.
