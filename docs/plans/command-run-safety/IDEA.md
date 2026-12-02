---
slug: command-run-safety
status: confirmed
mode: thorough
created: 2026-12-01
---

# Safe recovery and archive handling for Run a command

## What we're building

Make the **Run a command** card handle two risky situations safely: when pressing **Run** loses the reply from the machine even though the command may have started, and when archiving a thread happens while a command is running or might be starting.

## Why — the problem

- **Lost Run replies:** Today, pressing **Run** makes one call to the machine. If the reply is lost (a network drop, timeout, or transient error), the card stays waiting. Collin can then press **Decline**, or the lead can withdraw the card, while the command is actually running on the machine.
- **Archive during a command:** Archiving a thread commits uncommitted work and removes the thread's checkout. Today, archiving does not guard against a command that is running or may be starting in that checkout, so it can pull the folder out from under a live command.

## What good looks like

- If pressing **Run** does not get a clear answer from the machine, the card enters a safe in-between state instead of going back to waiting, so a running command cannot be silently declined or withdrawn.
- That in-between state survives a page reload and gives Collin a clear way to retry checking/starting it or to resolve it when the machine is back or cannot run it.
- If the machine clearly refuses to start the command (for example, the folder is missing or the machine does not support the command), the card does not get stuck retrying forever.
- Archiving a thread behaves safely and predictably while a command is running or in that in-between state, rather than deleting the checkout under an active command.

## Not doing

- Stopping or cancelling a running command from the card, showing live output while it runs, or expiring waiting cards (separate follow-up work).
- Any change to root (`sudo`) cards or the root sudo helper.
- Interactive commands or editing the command text on the card.

## Constraints

- Nothing runs without Collin's own press (the assistant and project lead still cannot press any button on a command card).
- Retrying after a lost reply must never run the same command twice.
- The lead still receives at most one final outcome message per card, and every card state survives a page reload.
