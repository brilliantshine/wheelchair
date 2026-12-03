---
slug: post-verify-card
status: confirmed
mode: thorough
created: 2026-12-02
---

# Post-verification card with Skip

## What we're building

A dedicated card in the thread that shows whenever the "Check it yourself" agent run is in progress, with a **Skip** button. While that check is running, the thread is held back from being accepted as Done. Clicking **Skip** stops the running check and accepts the thread as Done right away.

## Why — the problem

Today, the "Check it yourself" agent runs in the background with no card or indicator in the thread showing that it is active, and there is no way to stop it and move on as Done when you do not want to wait.

## What good looks like

- When the "Check it yourself" agent starts, its own card appears in the thread showing that post-verification is running.
- While it is running, the thread is blocked from being marked or accepted as Done.
- Clicking **Skip** on the card stops the running check and immediately accepts the thread as Done.
- If the check finishes normally instead of being skipped, the thread finishes as Done with its "Check it yourself" results.
- Threads in Quick or Skip verification mode (which do not run the "Check it yourself" agent) never show this card.

## Not doing

- Changing build verification or the full test suite run that runs before the pull request is ready.
- Changing Quick or Skip verification modes.

## Constraints

- Thorough plan: cover restarts, races (such as Skip clicked right as the check finishes), multi-repo threads, and automated tests in one pass.
- Existing Done cards, Check it yourself cards, and archived threads must keep working cleanly.
