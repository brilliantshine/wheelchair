---
slug: keep-lead-model
status: confirmed
mode: thorough
created: 2026-12-05
---

# Keep GPT leads on their assigned model

## What we're building

When Codex drops a GPT lead to Luna at a usage limit, Wheelchair detects the change and recovers the assigned model and reasoning setting. The lead continues on another eligible GPT account with room or waits for usage to reset.

## Why — the problem

Three active GPT leads reportedly dropped to Luna when their account was running low. Collin relies on a stronger model for lead work and needs the app to preserve that choice through usage limits.

## What good looks like

- Wheelchair catches a drop to Luna once Codex reports it and holds further messages until recovery. Codex may already have run a Luna turn.
- A lead keeps its assigned model and reasoning setting when moving to another GPT account.
- When the lead has to wait for usage to reset, it resumes on the same model and reasoning setting.
- The lead can pick up the conversation where it left off.

## Not doing

Manual restart for a live lead and switching accounts before the limit hits are separate changes.

## Constraints

Use GPT accounts that are already signed in and eligible on the lead's machine.
