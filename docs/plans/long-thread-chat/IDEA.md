---
slug: long-thread-chat
status: confirmed
mode: thorough
created: 2026-12-07
---

# Speed up long threads

## What we're building

Open long threads on recent messages, with pinned and unanswered cards visible and a way to load older messages. Keep the chat responsive while the lead is active by sending smaller responses and reading only the new transcript data when it grows.

## Why — the problem

A long thread on hearth had 14.8 MB across two lead transcripts. Opening a thread currently fetches and renders its full history. While the lead is active, an update can fetch and parse the whole transcript again. The chat response also includes duplicate cards and data the page may never read.

## What good looks like

- Recent messages appear without waiting for the entire history. Loading older messages keeps your place on screen.
- Thread search, message links, quotes, and asides still reach messages outside the first page.
- New messages and cards appear while you read, and pending, queued, and take-back behavior still works.
- Regression tests show that a long thread starts with a bounded response and rendered history, and that ordinary transcript growth reads only the new bytes.

## Not doing

Keep the existing chat interactions and stored history. The scope is the cost of opening and updating thread chat.

## Constraints

- Keep existing API callers working. Check their use of fields before removing or reshaping any data.
- Preserve pinned and active cards, credential warnings, import cutoffs, and ETag-based unchanged responses.
- Fall back to a full transcript read when the previous position can no longer be trusted.
