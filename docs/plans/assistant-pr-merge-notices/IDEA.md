---
slug: assistant-pr-merge-notices
status: confirmed
mode: thorough
created: 2026-12-05
---

# Pull request merge updates from the personal assistant

## What we're building

The personal assistant gives Collin a short update when all the pull requests for a thread's completed work have merged. It uses the same chat as the existing work-ready updates.

## Why — the problem

A work-ready update tells Collin when work is ready to test or merge. If it merges later, he has to check the thread or GitHub to find out. A thread can also have newer work underway by the time an earlier change lands.

## What good looks like

- When work is ready before it merges, the assistant shows the work-ready update and later adds a merge update. When all the pull requests have already merged at Done, it shows one merge update.
- If the thread needs several pull requests, the merge update waits for the full set for that completion. Reusing a pull request from earlier work does not hide or trigger the new update on its own.
- If earlier work merges while newer work is being verified, the update names the earlier merge and the thread keeps showing the newer verification.

## Not doing

The Package completion notices follow-up owns package-wide announcements and coordinator rules. An individual thread can still get a merge update when it belongs to a package.

## Constraints

Use the existing assistant notice history and visibility settings. Accept older saved completions that predate recorded pull request heads. For a completion with saved heads, use GitHub's observed heads to match the merge.
