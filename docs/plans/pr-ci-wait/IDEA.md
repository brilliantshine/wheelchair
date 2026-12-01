---
slug: pr-ci-wait
status: confirmed   # draft | confirmed
mode: thorough
created: 2026-12-01
---

# Skip the 5-minute PR wait on repos without CI

## What we're building

Let threads finish without waiting 5 minutes when a repository has no CI checks, while still waiting for CI on repositories that do. Each project can override whether the wait applies, and the app can avoid waiting by default on repositories without CI while turning the wait on when CI is detected or observed.

## Why — the problem

Right now, whenever a lead pushes a pull request and GitHub reports no checks yet, the lead always waits 5 minutes from the push before posting Done. That protects repos whose CI checks take a moment to register, but on repos that have no CI at all it wastes 5 minutes on every pull request even when nothing is going to run.

## What good looks like

- On a repository without CI, a pull request that GitHub reports as mergeable finishes right away instead of sitting for 5 minutes.
- You can explicitly turn the 5-minute no-checks wait on or off for a project when you already know whether it uses CI.
- On a repository that does have CI, the lead still waits for CI checks to register and pass before posting Done, rather than finishing early before checks appear.
- Multi-repository projects handle repos with and without CI sensibly without blocking a no-CI repo unnecessarily or skipping checks on a repo that has CI.
- The user guide reflects the new behavior and project setting.

## Not doing

- Changing the 30-minute overall wait window for pull requests or the 60-second poll interval.
- Changing GitHub's own branch-protection rules or auto-merge's 2-minute check window.
- Running or configuring CI workflows on GitHub itself.

## Constraints

- Pull requests on repositories with CI must not post Done while checks are still failing or running once GitHub reports them.
- Existing projects and threads must keep working cleanly without manual migration.
- Changes to user-facing behavior or settings must update `docs/guide/` in the same change.
