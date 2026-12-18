---
slug: restart-special-leads
status: confirmed
mode: two-part
created: 2026-12-18
---

# Restart the personal assistant and project leads

## What we're building

A way for Collin to restart his personal assistant and a project's project lead while
they are running, the way he can already restart a normal thread's lead.

## Why — the problem

Today the personal assistant and project leads can only be restarted after they have
already stopped. When one is running but stuck or confused, there is no option to restart
it.

## What good looks like

- A running personal assistant or project lead shows a Restart lead option, in the same
  places a normal thread's lead does.
- Pressing it replaces the stuck lead with a fresh one, which keeps the conversation's
  queued messages, open questions and Collin's answers.
- Messages Collin sent, or that were waiting for it, are not lost in the swap.
- A project lead's ongoing jobs (followed threads, scheduled runs, work handed to other
  threads) keep going after the restart.

## Not doing

- Changing how normal thread leads restart.
- Restarting the assistant or project lead automatically when it looks stuck.
- Telling the new lead what Collin last said and warning it about a request the old lead may
  already have acted on (split into its own follow-up thread, D13).

## Constraints

- None yet.
