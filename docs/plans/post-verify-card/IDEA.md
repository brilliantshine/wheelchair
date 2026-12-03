---
slug: post-verify-card
status: draft
mode: thorough
created: 2026-12-02
---

# Post-verification card with Skip

## What we're building

A dedicated card in the thread that appears whenever post-verification is running. While post-verification is active, it blocks finishing the thread as Done and offers a Skip button that stops post-verification and accepts the thread as Done.

## Why — the problem

Today, there is no dedicated card showing when post-verification is running or giving a one-tap way to stop it and move on as Done when you do not want to wait.

## What good looks like

- When post-verification starts, its own card appears in the thread showing that it is running.
- While it is running, finishing as Done is blocked.
- Clicking Skip stops post-verification and accepts the thread as Done.

## Not doing

- To be confirmed once we pin down which verification step and Done action this card covers.

## Constraints

- Thorough plan mode: cover restarts, concurrent actions, and tests in one pass.
