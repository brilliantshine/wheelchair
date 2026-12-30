---
slug: linear-sign-in
status: confirmed
mode: thorough
created: 2026-12-29
---

# Sign in to Linear from Settings

## What we're building

A Linear section in wheelchair's Settings where the user signs in through the browser, sees whether they are connected and as whom, reconnects, and signs out. Behind it is one shared way for wheelchair to read and write Linear issues, which the later parts of the Linear package use.

## Why — the problem

Wheelchair has no link to Linear today, so teammates who work there cannot see what wheelchair is doing, and the user has to keep the two in step by hand. The board, thread updates, comment replies and handovers planned next all need a safe sign-in and a dependable connection first.

## What good looks like

- The user signs in from Settings and sees which Linear person and workspace they are connected as.
- The connection stays working without signing in again during regular use.
- When it does break, Settings says so and offers a way to reconnect.
- Signing out ends wheelchair's access.
- The sign-in never shows up in chat, logs, agent conversations or handoff files.
- Wheelchair can create and change issues and comments, and can read people, teams and labels.
- After an outage, waiting writes finish and nothing is created or posted twice.

## Not doing

- Noticing changes made in Linear on a regular check (moved to its own thread, "Notice changes made in Linear").
- Linking board items to issues, or showing Linear issues on the board.
- Creating or updating issues for threads.
- Setting up a workspace, including creating teams or labels, or moving the board over.
- Answering Linear comments.
- Attaching handoff files to issues.

These are the later parts of the package.

## Constraints

- No public web address is required.
- Requests stay within Linear's usage limits.
- Later parts of the package share this one Linear service.
