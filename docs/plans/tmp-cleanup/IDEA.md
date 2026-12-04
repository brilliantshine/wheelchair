---
slug: tmp-cleanup
status: confirmed
mode: thorough
created: 2026-12-04
---

# Automatic /tmp cleanup for long-running machines

## What we're building

Automatic containment and cleanup for the temporary files created by wheelchair sessions, verifiers, browser tests, and CLI tools. Temporary data is kept tidy as sessions finish, and leftover temp folders are swept periodically so `/tmp` does not fill up on always-on machines.

## Why — the problem

On hearth, the 14 GB `/tmp` space filled to 100% over about 8 days and blocked verification and tests. The space went to leftover verifier folders (6.0 GB across 314 folders), Playwright browser caches and temp folders (3.7 GB across 1,370 folders), `/tmp/claude-1000` (3.2 GB), and other `wc-*` folders (0.6 GB).

Today, stopping a session removes its git worktree, and running a test suite only sweeps its own test-run folders when the next test starts. Nothing cleans up temporary folders created by verifiers, browser runs, or CLI tools, so they pile up until the machine runs out of space.

## What good looks like

- Long-running machines running repeated sessions, verifiers, and browser tests stay well below their `/tmp` limit without manual cleanup.
- When a session or verifier finishes — or dies unexpectedly — the temporary files it created are cleaned up automatically.
- Stale leftover folders from verifiers, Playwright, Claude, and other `wc-*` runs are swept automatically once they are no longer in use.
- Running sessions, active verifiers, active tests, and unrelated files in `/tmp` are never touched.

## Not doing

- Changing OS mount sizes or configuring system-wide cleanup services (such as `systemd-tmpfiles`).
- Touching `/tmp` files owned by other users or belonging to unrelated programs.
- Changing how thread worktrees or archived thread artifacts are stored or pruned.

## Constraints

- Never delete temporary files belonging to a live session, running verifier, or active test run.
- Cleanup must be safe against symlinks and path tricks so it never deletes anything outside the intended temporary folders.
- Must work on both Linux and macOS without breaking existing test isolation or full-run locking.
