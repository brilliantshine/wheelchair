---
slug: user-run-commands
status: confirmed
mode: two-part
created: 2026-11-30
---

# Let an agent ask Collin to run an ordinary command

## What we're building

A new card an agent's lead can post when it needs Collin to run a command that does not
need root. The card shows the exact command, what it does and why. Collin can run it from
the card, decline it, or talk about it, and the exit code and output go back to the lead,
the same way a sudo card works today, but without root.

## Why — the problem

Today the only "please run this" card is the sudo card, and it is for root commands only.
When an agent needs Collin to run something ordinary (because it was blocked from running
it, or because it should not run it without his say-so), the lead can only ask in a reply
or a needs card. Collin then has to find a terminal, run it by hand, and paste the result
back. The agent learns nothing until he does.

## What good looks like

- A lead posts the card; Collin sees the command, what it does and why, in the thread.
- A waiting card shows under Needs you.
- Pressing Run runs the command on the thread's machine as Collin's normal user (not root),
  and the card then shows that it is running, then the exit code and output.
- The lead receives the outcome (ran with exit code and output, declined, or failed)
  without Collin copying anything.
- Decline and Talk about it work as they do on a sudo card, and the lead can withdraw a
  card that is no longer needed.

## Not doing

- Commands that need typing or a browser while they run (such as `gh auth login`). The
  command runs with no input, like a sudo card's command.
- Changing how agents run their own commands, or the "Permission needed" card.
- Changing the sudo card.

## Constraints

- Nothing runs without Collin pressing Run on that card.
- Works from a phone, like every other card.
