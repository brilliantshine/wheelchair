---
slug: split-app-sessions
status: confirmed
mode: thorough
created: 2026-12-29
---

# Split up the app file that starts agents and delivers their messages

## What we're building

The wheelchair app has one file, `viewer/app/sessions.js`, that starts agents, keeps track of
them and delivers messages to and from them. It is 6,260 lines long. We are splitting it into
focused files, each about one job, without changing what the app does.

## Why — the problem

The file is too big for a person or an agent to read in one go, and nearly every change to
how threads and agents work has to touch it. Threads working at the same time run into each
other there. Several parts of it change the same shared information, so it is hard to tell
what a change might affect.

## What good looks like

- Every file that comes out of the split is under 1,000 lines, and most are under 500.
- The function that handles everything an agent reports, about 930 lines today, is broken into
  named steps.
- Each piece of shared information has one file that owns it.
- Someone looking for one job, such as retrying a message, can find its file from
  `viewer/AGENTS.md`.
- Starting, messaging, stopping and restarting agents work exactly as before. Messages arrive
  in the same order, retries behave the same, and work in progress survives an app restart.
- The existing tests pass with only path or import changes.

## Not doing

- No new features, and no fixes to behaviour found along the way; those are noted separately.
- No splitting of other large files or of old tests.
- No changes to the machine service, or to the thread page script, which is a later part of
  the package.

## Constraints

- Same requests and answers, same saved files, same startup and restart recovery.
- No build step and no new runtime dependencies.
- The size and lint rules in `CONTRIBUTING.md` apply. Any new file over 1,000 lines needs
  Collin's approval.
- `viewer/AGENTS.md`, the test map and any references to moved code are updated in the same
  change.
- Check for other threads changing message delivery before moving it.
- If one pull request is too big to review safely, the package lead is told so the work can be
  divided.
