---
slug: split-machine-service
status: confirmed
mode: thorough
created: 2026-12-28
---

# Split up the program that runs agents on each machine

## What we're building

Wheelchair has one program on each machine that starts, watches and stops agents. Almost all
of it lives in a single file of 9,374 lines, `machine/service.js`. We are splitting it into
focused files, each about one job, without changing what the program does.

## Why — the problem

The file is too big for a person or an agent to read in one go, and nearly every change to
how agents run has to touch it. Threads working at the same time run into each other there,
and it is hard to tell what a change might affect.

## What good looks like

- Every file that comes out of the split is under 1,000 lines, and most are under 500.
- The longest functions are broken up where they are the reason a file stays big.
- Someone looking for one job, such as stopping an agent, can find its file from
  `machine/AGENTS.md`.
- Starting, messaging, stopping and restarting agents work exactly as before, including
  picking up agents that were already running when the program restarts.
- The existing tests pass with only path or import changes.

## Not doing

- No new features, and no fixes to behaviour found along the way; those are noted separately.
- No splitting of other large files or of old tests.
- No changes to the app's pages or to `viewer/app/sessions.js`, which is a later part of the
  package.

## Constraints

- Same requests and answers between the app and the machine program, same saved files, same
  startup and restart recovery.
- No build step and no new runtime dependencies.
- The size and lint rules in `CONTRIBUTING.md` apply. Any new file over 1,000 lines needs
  Collin's approval.
- `machine/AGENTS.md`, the test map and any guide references to moved lines are updated in the
  same change.
- If one pull request is too big to review safely, the package lead is told so the work can be
  divided.
