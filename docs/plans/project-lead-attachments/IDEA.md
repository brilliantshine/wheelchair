---
slug: project-lead-attachments
status: confirmed
mode: thorough
created: 2026-12-13
---

# Attach files in project-lead chat

## What we're building

Collin can attach files directly to messages in project-lead chat. The project lead can use those files when answering and pass them to the relevant thread when Collin asks.

## Why — the problem

When a question depends on a file, Collin needs a way to give the project lead the file and the question together.

## What good looks like

- The chat shows each file with the message that sent it.
- If the project lead restarts before or after delivery, it can still find and use the file from the original message.
- When Collin asks the project lead to pass a file on, the intended thread receives the file with enough context to use it.

## Not doing

Thread subscriptions, delegated thread management, scheduling, and project memory are separate parts of the package.

## Constraints

The project lead works within its own project. File handoff follows Collin's request.
