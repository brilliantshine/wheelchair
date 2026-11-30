---
slug: agy-aside-support
status: confirmed
mode: thorough
created: 2026-11-29
---

# Antigravity aside support

## What we're building

Side-conversation (aside) support for threads running on Antigravity. When Collin highlights part of a message in an Antigravity thread and starts a side conversation, he can ask follow-up questions, explore details, and send conclusions back to the main thread just like on Claude, GPT, and OpenRouter threads.

## Why — the problem

Today, opening a side conversation on an Antigravity thread is refused because Antigravity does not support asides yet. Whenever a thread runs on Antigravity, Collin loses the ability to branch off a quick question without cluttering the main thread.

## What good looks like

- Starting a side conversation from a message in an Antigravity thread works instead of returning an unsupported error.
- The side conversation has the context of the main thread and supports multi-turn follow-ups in the aside panel.
- Full-access mode, thinking harder, retrying, summarizing, and sending an answer back to the main thread all work as expected; when Settings is on read-only aside access, Antigravity asides refuse cleanly with a message directing Collin to switch aside access to Full in Settings.
- Errors, quota limits, and restarts during an Antigravity side-conversation turn are reported and recovered cleanly.

## Not doing

- Adding aside support for other unsupported tools (such as Kimi Code).
- Modifying the Antigravity CLI itself.
- Redesigning the aside UI or changing how asides work for Claude, GPT, or OpenRouter.

## Constraints

- Must work with the installed Antigravity CLI (`agy`) as it exists today.
- Must follow wheelchair's connector contract (all tool-specific logic stays inside `connectors/agy/`, with no tool-name checks outside `connectors/`).
- Must not regress aside behavior on Claude, GPT, or OpenRouter threads.
