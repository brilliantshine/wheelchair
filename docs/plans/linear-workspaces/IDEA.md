---
slug: linear-workspaces
status: confirmed
mode: thorough
created: 2026-12-30
---

# Sign in to Linear from each project's settings

## What we're building

Linear sign-in moves from wheelchair's main Settings page into each project's settings. Different projects can use different Linear workspaces at the same time. A project picks a workspace the user is already signed in to, or signs in to another one.

## Why — the problem

Wheelchair can hold one Linear person and one workspace for the whole install. Someone whose projects belong to different companies or teams can only connect one of them, and the later Linear parts would send every project's work to that one workspace.

## What good looks like

- Each project's settings show which Linear workspace it uses and as whom.
- Two projects can use two different workspaces at once, and both keep working.
- Projects on the same workspace share one sign-in, so the user signs in once.
- A project only ever reads or writes its own workspace.
- A problem with one workspace does not stop the others.
- The user can see every workspace they are signed in to.
- Someone already signed in before the update is still signed in after it.

## Not doing

- Noticing changes made in Linear.
- Choosing a Linear team or project, or linking board items to issues.
- Creating or updating issues for threads.
- Setting up a workspace, answering comments, or attaching handoff files.

These are later parts of the package.

## Constraints

- Whether one sign-in covers one workspace, and whether several can be held at once, is tested with real sign-ins by the user before the design is settled.
- Sign-ins never show up in chat, logs, agent conversations or handoff files.
- Later parts of the package share this one Linear service and must say which workspace they mean.
- No public web address is required.
