---
slug: feature-packages
status: confirmed   # draft | confirmed
mode: two-part   # thorough | two-part | proof-of-concept
created: 2026-11-30
---

# Feature packages

## What we're building

A new size of work, one step above a planned feature: a feature package. When something
is too big for one feature thread, the lead of that thread becomes the package's
coordinator. It roughly plans which threads are needed and in what order, starts them,
and keeps them moving together until the whole package ships.

## Why — the problem

Today the biggest unit is one planned feature, ending in one pull request. Work that
really needs several threads has to be split by hand, and nothing keeps track of how the
pieces fit, what order they go in, or whether the whole thing is finished.

## What good looks like

- From a thread, a lead can tell the work is package-sized and set up a package; that
  lead becomes the coordinator.
- The coordinator writes a rough list of the threads needed and their order.
- The package has its own place in the threads sidebar, with its threads under it.
  Finished and archived threads stay listed under the package.
- Collin talks to each thread directly. The coordinator answers questions about the
  package as a whole, points him to the right thread for anything else, and can act on
  his behalf in a member thread when needed.
- On the Agents tab, the coordinator is the top node and the member threads' leads sit
  under it; double-clicking a lead opens that lead's page.

## Not doing

- A package is not a feature plus a hardening follow-up; that stays a two-part feature.
- A feature thread splitting something off does not create a package; that stays a stub.
- The coordinator does not downgrade a package to a single feature on its own; only
  Collin can, by cutting the scope to fit well within one feature.

## Constraints

- Builds on the existing thread, stub and lead machinery rather than replacing it.
