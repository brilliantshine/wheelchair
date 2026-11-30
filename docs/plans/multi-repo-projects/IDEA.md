---
slug: multi-repo-projects
status: draft
mode: thorough
created: 2026-11-29
---

# Native multi-repo projects

## What we're building

Native support in wheelchair for projects that span multiple git repositories, so planning, agent work, and pull requests work smoothly across them instead of treating every repo as an isolated project.

## Why — the problem

Today wheelchair assumes every project is a single git repository folder, and every thread gets one worktree, one branch, and one pull request. When a product or feature spans multiple repos, the user has to juggle separate projects, approve cross-project `reach` links by hand, split planning across threads, and cannot easily keep context or tests aligned across repos.

## What good looks like

(To be refined once the user picks the core multi-repo model.)

## Not doing

(To be refined once the user picks the core multi-repo model.)

## Constraints

- Existing single-repo projects, threads, worktrees, and pull requests must keep working without migration pain.
- Must follow `CONTRIBUTING.md` rules for `viewer/`, `machine/`, and `protocol/`.
