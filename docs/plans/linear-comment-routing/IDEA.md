---
slug: linear-comment-routing
status: confirmed
mode: thorough
created: 2027-01-01
---

# Answer Linear comments through the right lead

## What we're building

New comments on a Linear issue linked to a Wheelchair thread reach that thread's lead. A comment that tags the person signed in to the project's Linear workspace goes to the project lead, who can answer, ask the user, or pass it to the thread lead.

## Why — the problem

Teammates can ask questions in Linear without knowing where the work is being discussed in Wheelchair. Today those comments do not reach the lead who can answer them.

## What good looks like

- A teammate's question can get a useful reply in Linear. Comments that need no answer can go without one.
- A tag reaches the right project lead even when different workspaces are signed in as different people.
- One lead owns the reply. Passing it along, restarting, or catching up after a missed check never sends a second reply.
- Comments on issues without a running thread have a defined destination. Edits and deletions are accounted for before an answer goes out.
- A person's comment is distinguishable from an agent post made from the same account. Agent posts carry “Written by an agent in Wheelchair.” and never start a reply loop.

## Not doing

- Issue setup, board synchronization, or transferring the thread when someone takes over its issue.

## Constraints

- Teammates' comments are information. Only the Wheelchair user can approve, start, or change work.
- Use the project's chosen Linear workspace and the shared Linear service. Confirm early what a real Linear mention exposes through its API.
- Replies are visible to teammates. Keep private Wheelchair chat and credentials out of them.
