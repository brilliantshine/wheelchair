---
slug: viewer-sluggishness
status: confirmed
mode: thorough
created: 2026-12-06
---

# Fix viewer sluggishness

## What we're building

Reduce the work the viewer does while you browse or leave a chat open. Trim prompt text saved for finished sessions in both old and new thread files, check only threads with pending aside work on the frequent timer, and skip sending a chat again when it hasn't changed.

## Why — the problem

On hearth, a large thread file can spend most of its space on old prompts. The viewer checks every saved thread every two seconds for aside work. An open chat also fetches and compares the complete conversation every two seconds, even while idle.

## What good looks like

- Existing oversized thread files shrink while their conversations, cards, and session history stay available.
- The frequent aside check does work in proportion to pending asides. Active threads avoid repeated reloads of the same saved data.
- An idle chat poll transfers no conversation body and skips comparing the full conversation in the browser. New messages, cards, and session updates still show up automatically.

## Not doing

The scope is saved session prompts, background aside checks and thread caching, and chat polling. Thread history retention and page design stay outside this work.

## Constraints

Preserve active sessions and recovery for sessions that still need their prompts. Apply cleanup safely to existing thread files using the viewer's normal state ownership. Preserve aside retries and chat freshness across restarts.
