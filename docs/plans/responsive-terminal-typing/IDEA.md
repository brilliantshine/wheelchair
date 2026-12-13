---
slug: responsive-terminal-typing
status: confirmed
mode: thorough
created: 2026-12-12
---

# Make terminal typing responsive

## What we're building

Make the in-app terminal responsive when Typing is on. Let Collin type and press Enter to help a running agent, including when messages are queued or the app shows a warning.

## Why — the problem

Typing can take about five seconds per character. Sometimes the app blocks Enter when an agent needs a response, so Collin has to open a terminal outside the app to continue.

## What good looks like

- Ordinary typing keeps up, and the terminal receives keys in the order they were pressed.
- Collin can answer a prompt or press Enter with a message queued or a warning visible.
- Queued messages remain accounted for when Collin steps in.

## Not doing

Changes to the terminal's view-only experience.

## Constraints

The terminal is a last resort for stepping in while the agent's normal chat controls are unavailable.
