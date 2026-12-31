---
slug: linear-onboarding
status: confirmed
mode: thorough
created: 2026-12-31
---

# Let the project lead set up Linear and move the board over

## What we're building

When someone turns Linear on for a project, that project's lead helps them move in. It compares everything on the board with the issues already in Linear, proposes what to do with each item, and carries it out once the user approves. It can also set up what the project needs in Linear, such as labels and teams.

## Why — the problem

Board items can be linked to Linear issues today, but only one at a time and by hand. Someone with a full board has to work out which items already have an issue, create the rest, and set up matching labels in Linear themselves. Until they do, teammates in Linear see only part of the work.

## What good looks like

- Turning Linear on in a project starts a setup step with its project lead.
- The user sees one proposal covering every current board item: create an issue, link to an existing one, merge with another item, or drop as redundant.
- Nothing changes in Linear or on the board until the user approves.
- The setup can be stopped and resumed, and never creates the same thing twice.
- The user can ask the project lead to create labels, teams, workflow states and projects in Linear, and to manage the board's categories.
- When something needs admin access, the user is asked for it. If they are not an admin, they are told exactly what a workspace admin must do.

## Not doing

- Giving every new thread an issue, or keeping issues up to date as work moves (its own part).
- Answering Linear comments, or handing a thread over when its issue is reassigned (later parts).
- Changing how a single board item is linked, unlinked or reassigned.

## Constraints

- A project lead only reads and changes its own project's Linear workspace.
- Uses the shared Linear service, `hub.linear`; new operations are added there.
- Linear sign-in details stay out of chat, logs, agents and handoff files.
- Requests stay within Linear's usage limits.
