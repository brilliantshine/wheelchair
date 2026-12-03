---
slug: send-now-shortcuts
status: confirmed
mode: thorough
created: 2026-12-02
---

# Make "Send now" send immediately in Claude, Codex, and Antigravity

## What we're building

When you tap **Send now** on a queued message while a lead is mid-turn, wheelchair should actually put that message into the running turn using the terminal shortcut each CLI expects, instead of only pasting the text and pressing Enter. This covers Claude, Codex, and Antigravity (`agy`).

## Why — the problem

Today, tapping **Send now** sends the message the same way as a normal turn-end send: paste the text and press Enter. For CLIs where a mid-turn send needs a specific terminal shortcut (or behaves differently from an idle Enter), pressing Send now either sits queued inside the CLI until the turn finishes or fails to reach the running turn right away.

## What good looks like

- While a Claude, Codex, or Antigravity lead is busy on a turn, tapping **Send now** on a queued message delivers it immediately into the terminal using that CLI's mid-turn send shortcut, and the message is taken up without waiting for the turn to end.
- If the turn happens to finish right as you tap **Send now**, the message still goes through cleanly as a normal message instead of getting stuck or dropped.
- Other CLIs (such as Kimi and Pi) keep their current behavior without breaking.

## Not doing

- Adding new mid-turn shortcuts for Kimi or Pi.
- Changing how normal (turn-end) queued messages are delivered.
- Changing the thread UI layout or adding a separate "interrupt" button (unless needed as part of the Send now behavior we decide on).

## Constraints

- Tool-specific shortcut behavior must live inside each CLI's connector under `connectors/`, not as CLI-name checks in the hub or machine service.
- Existing submit verification, retry safety, and duplicate-submit protection must remain intact.
- Works on both Linux and macOS machines running wheelchair.
