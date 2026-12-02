---
slug: command-card-solid
status: confirmed
mode: thorough
created: 2026-12-01
---

# Make the Run a command card solid

## What we're building

A follow-up to the **Run a command** card that lets Collin see a command's output live as it runs, automatically expires waiting command cards after a configurable time (default 1 hour, controlled from Settings), and returns the right response when a tap lands on a withdrawn command card.

## Why — the problem

Right now, once Collin taps **Run** on a command card, he has to wait until it finishes (up to 10 minutes) before seeing any output. Waiting command cards also stay open indefinitely instead of expiring like sudo cards, and tapping a withdrawn command card currently returns a generic withdrawn error instead of the command-specific status and assistant checks.

## What good looks like

- While a command is running, output appears live on the card as the command writes it, rather than staying blank until the command exits.
- A command card left waiting without being run expires automatically after the configured duration (default 1 hour, adjustable in Settings → Threads, including Never), shows as expired on the card, stops waiting on Collin, and notifies the lead.
- A tap on a withdrawn command card runs the archived, assistant, and waiting checks before the withdrawn check, returning the expected command-card response, covered by an automated test.

## Not doing

- Stopping a running command from the card (split into its own follow-up thread: "Stop a running command from the card").
- Handling dropped connections at Run or archiving a thread while a command is running (handled in the separate "Run a command card: dropped connections and archive" thread).
- Interactive input to a running command, commands that run longer than 10 minutes, or background processes that outlive the command.
- Changing how sudo cards work.

## Constraints

- Commands still run as Collin's normal user in the thread's checkout with no stdin, a 10-minute cap, and process-group cleanup.
- Everything shown to Collin or delivered to the lead stays terminal-safe and readable on a phone.
- Protocol rules (`protocol/app/cards-lead.md`, `protocol/app/lead.md`) and user guide (`docs/guide/`) stay in sync with any visible behavior changes.
