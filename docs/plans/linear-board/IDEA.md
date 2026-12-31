---
slug: linear-board
status: confirmed
mode: thorough
created: 2026-12-30
---

# Connect project board items to Linear issues

## What we're building

A project's board can follow a team or project in Linear. Board items can be tied to Linear
issues, and the board shows who has each piece of work, whether it was assigned here or in
Linear.

## Why — the problem

Today the board only knows about this install's own threads and saved ideas. Someone whose
team plans in Linear has to look in two places, cannot see from the board who has a piece of
work, and can start something a teammate has already taken.

## What good looks like

- Project settings have a Linear switch and a choice of team or project, inside the workspace
  that project already uses.
- A board item can be linked to an existing issue, given a new one, or unlinked.
- With Linear on, the board shows issues assigned to or created by the user, and who has each.
- Reassigning on the board shows up in Linear, and reassigning in Linear shows up on the board.
- When someone takes an item on, the board shows it. If two people pick up the same item, both
  can see who has it.
- Board lanes and categories match the states and labels Linear already has. The user can tell
  what happens to a category that has no matching label.
- Items without an issue stay visible and keep working.
- The board stays usable, and says plainly what is going on, when both sides changed, an issue
  was deleted, or Linear cannot be reached.

## Not doing

- Creating issues for existing items because Linear was turned on.
- Creating labels, states, teams or projects in Linear (the project lead part does this).
- Giving every new thread an issue automatically, or posting progress to issues (next part).
- Answering Linear comments, or handing a thread over when its issue is reassigned (later parts).

## Constraints

- Use the shared Linear service (`viewer/app/linear/`, `hub.linear`), including its check for
  changes, which runs about once a minute. No public web address.
- A project only reads or writes its own Linear workspace.
- One user per install.
- Linear sign-in details stay out of chat, logs, agents and handoff files.
