---
slug: linear-changes
status: confirmed
mode: thorough
created: 2026-12-30
---

# Notice changes made in Linear

## What we're building

A regular check that notices when someone edits an issue or writes a comment in Linear. Other parts of wheelchair can ask to be told about those changes. It covers every Linear workspace the user is signed in to.

## Why — the problem

Wheelchair can read from Linear and write to it, but it never finds out when a teammate changes something there. Without that, a board item would go stale after its issue moves, a teammate's comment would sit unanswered, and reassigning an issue would do nothing.

## What good looks like

- A change made in Linear reaches the parts of wheelchair that asked for it within a minute or two.
- After wheelchair restarts or Linear is unreachable for a while, changes made in between still arrive.
- The same change is not acted on twice.
- A problem with one workspace does not stop the others.
- After signing out, switching account, or moving a project to another workspace, nothing acts on changes from the old one, and each part starts again from what Linear says now.
- When nothing needs changes from a workspace, wheelchair does not check it.

## Not doing

- Reacting to changes. Updating the board, answering comments and offering handoffs are later parts of the package.
- Anything new to see or press in the app.
- Instant updates.
- Noticing that a comment or issue was permanently deleted. A part that cares looks the item up.

## Constraints

- No public web address is required.
- Linear discourages frequent checking, so each check asks only for what changed since the last one.
- A project only ever hears about changes from its own workspace.
- Later parts share this one service, `hub.linear`.
