---
slug: linear-thread-issues
status: confirmed
mode: thorough
created: 2026-12-31
---

# Give new threads a Linear issue and keep it current

## What we're building

A switch in a project's settings that gives every new thread its own Linear issue, or keeps
the issue the thread was started from. As the thread moves through its major steps, its issue
is kept current with short updates a teammate can read.

## Why — the problem

A thread can be tied to a Linear issue today, but only by hand, and nothing is said on the
issue once work begins. Teammates who plan in Linear cannot see what a thread is working on
or how far it has got, unless the user writes it up themselves.

## What good looks like

- With the switch on, a new thread has a Linear issue without the user doing anything.
- A thread started from an existing issue uses that issue.
- Saved ideas, follow-ups, packages and later rounds are covered, and no piece of work ends up
  with two issues.
- A teammate reading only the issue can tell where the work stands: planning, approved,
  building, checking, pull request ready, merged, blocked or archived.
- Updates are short and plain. They hold no detailed log and nothing from private chat.
- When Linear is down or signed out, threads start and run as usual.

## Not doing

- Creating issues for threads that already exist when the switch is turned on.
- Creating labels, states, teams or projects in Linear (the project lead part).
- Reading or answering comments on issues (a later part).
- Handing a thread over when its issue is reassigned (a later part).

## Constraints

- Use the shared Linear service (`viewer/app/linear/`, `hub.linear`).
- Posts come from the signed-in user, with the line "Written by an agent in Wheelchair."
- A project only reads or writes its own Linear workspace.
- A Linear problem never holds up a thread's work.
- Some updates are made by the app and some written by the thread's lead. Planning decides which.
