---
slug: package-finish-notices
status: confirmed
mode: thorough
created: 2026-12-04
---

# Package finish notices

## What we're building

The personal assistant chat shows a short update when a whole package finishes. Wheelchair uses each member's current completion when it decides whether the package is finished, whether dependent work can start, and whether the package can be archived.

## Why — the problem

Collin has to check the package to find out whether it finished. A member can reopen after its pull request merges, and the earlier merge can make the package look finished while that member is still working.

## What good looks like

- Collin gets one update for the package's current finish, even if the hub restarts while the coordinator is catching up.
- Reopened member work keeps the package open, holds dependent work that is still waiting, and blocks package archiving through verification. Withdrawing the reopened work can restore the previous merged completion.
- Updates distinguish finished packages from deliberately stopped packages that reach the existing finish point.

## Not doing

The parent work covers notices for individual and package-member threads, new requests from the coordinator, and project lead consultation. Already opened members keep running under the existing rules. The package handoff follow-up covers moving coordinators and members between hubs, including waiting before moving a coordinator with reopened work.

## Constraints

Use the personal assistant's existing opt-in and notice delivery. Preserve the existing rules for stopped packages, archived members, and members handed off elsewhere.
