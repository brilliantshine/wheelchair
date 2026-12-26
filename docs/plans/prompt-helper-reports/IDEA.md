---
slug: prompt-helper-reports
status: confirmed
mode: thorough
created: 2026-12-26
---

# A finished helper's report arrives promptly

The north star. Written before any design questions, confirmed by the user, then held
stable while PLAN.md churns.

## What we're building

Agents start helpers, such as a verifier that checks a build, and then need their reports.
When a helper finishes, its report should reach the agent that started it promptly, even if
that agent is still in the middle of a turn. This is for agents that run without terminals.

It is round 1 of three. Round 2 closes the gaps that keep some projects and agents on
terminals. Round 3 makes running without terminals the default everywhere.

## Why — the problem

A report is delivered only when the agent waiting for it ends its turn. In thread
1a68f273518e, on another install, a verifier finished in under 3 minutes, but the agent that
started it stayed in one turn for about 5.5 hours, until someone opened its terminal. The
finished report sat in a queue the whole time.

Agents without terminals follow the same rule today, so moving every project to them would
not remove this stall by itself.

## What good looks like

- A helper finishes while its starter is still working, and the starter acts on the report
  without its turn having to end first.
- Two cases differ: a lead that is in the middle of answering Collin, and any Kimi or
  Antigravity agent. They are told a report is waiting, wrap up, and get it as soon as their
  turn ends.
- Every report arrives once: none lost, none acted on twice, including when an agent is
  restarted around the same moment.
- It works for every kind of helper and every AI that Wheelchair runs without a terminal.
- A test shows it: a terminal-free sub-lead is still in a turn when its verifier reports, and
  it receives the report in that turn.
- Collin sees nothing new in the chat. Builds just stop stalling here.

## Not doing

- Changing how agents in terminals receive reports.
- Turning on terminal-free agents for more projects. That is rounds 2 and 3.
- More alarms about stuck agents. PR #444 already has those.

## Constraints

- Builds on the stuck-agent recovery from PR #444.
- The cause is fixed where reports are delivered. A reminder in the agents' instructions is
  not enough by itself.
